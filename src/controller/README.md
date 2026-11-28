# Controller：一个 Node 进程里的控制层

本目录内模块都是同一 Node 的库；不是每个文件夹启动一个服务。`main.ts` 启动 `runtime.ts` 组合根。Router/NPU/Tunnel/CSI 使用现有 Worker Threads；短时云任务只在需要时启动 Worker。原生 hostapd、dnsmasq、wireguard-go、RKLLM 的进程不能算作 Node 线程。

## 分层

| 目录 | 责任 |
| --- | --- |
| `supervisor/` | Worker 注册、启停、状态、重试和退出回收；systemd 负责 Node 崩溃恢复 |
| `event-log/` | AI 可读 JSONL、递归脱敏、容量限制和轮转 |
| `api/` | 本机 HTTP 鉴权、请求大小限制；请求入总线由命令消费者处理 |
| `scheduler/` | 一个时钟管理多个任务；持久化启停、间隔、下次运行时间 |
| `task-queue/` | 磁盘 pending/processing/results、去重、取消、中断恢复和云调用预算 |
| `memory-monitor/` | MemAvailable、进程 RSS、PSI 可用性、cgroup RAM/Swap，迟滞与降载建议 |
| `message-bus/` | 有界生产消费队列、背压、单消费者串行、消费者间独立推进 |
| `gateway/` | 外部设备、Worker 和原生进程 JSONL 到统一消息格式的转换 |
| `module-registry/` | 功能声明与可发现能力；扩展在代码中显式注册 |

```mermaid
flowchart LR
 A[设备 / AI API] --> G[Gateway 鉴权与格式校验]
 W[Worker / 原生程序] --> G
 T[Scheduler] --> Q[有界消息队列]
 G --> Q
 Q --> C[命令消费者]
 Q --> E[设备状态消费者]
 Q --> L[日志消费者]
 C --> J[持久任务队列]
 J --> R[受预算与内存门禁保护的执行器]
 M[内存监视器] --> C
 R --> W
```

总线承载设备状态、控制命令、感知摘要和结果。Wi-Fi/IP 数据转发继续走内核；原始 CSI 大矩阵不进入控制消息队列。消息必须先入队后消费，不把发布等同执行成功。总线总量128份投递/256KiB，每消费者32份；每消息16KiB以内。队满返回背压，HTTP 对应429。没有订阅者时明确拒绝。内存消息重启即丢失；需重启恢复的工作必须使用持久任务 API。

## AI 可读与可操作的 API

默认监听 `127.0.0.1:18002`，不直接向家庭网络开放。凭据位于运行目录 `controller-api.token`（0600）。客户端从文件或安全注入取得 Bearer Token；不把值放进仓库、URL或日志。通过现有 SSH/WireGuard 管理路径使用。原 Router UI/API 仍为18001。

| 方法与路径 | 用途 |
| --- | --- |
| GET `/health` | 无敏感信息的存活检查 |
| GET `/v1/status` | 线程、内存、队列、调度和日志状态 |
| GET `/v1/modules` | 功能声明、实际状态与期望开关 |
| GET/PUT `/v1/scheduler` | 读取/设置 `{"enabled":false}`；或 `{"job":"queue","enabled":true,"intervalMs":10000}` |
| PUT `/v1/modules/npu`、`csi`、`cloud` | `{"enabled":true/false}` 持久化开关 |
| GET/POST `/v1/tasks` | 查询/提交有到期时间的云审阅任务 |
| DELETE `/v1/tasks/:id` | 取消尚未执行的任务；运行中返回冲突 |
| GET `/v1/logs?limit=100` | 最近最多200条脱敏事件 |
| GET `/v1/memory`、`/v1/bus` | 资源与消息背压统计 |
| POST `/v1/messages` | 白名单 `device.status`、`device.alert`、`csi.summary`；只提交环境摘要 |

任务字段为 `id`（UUID）、`createdAt`、`expiresAt`（最多1小时）、`reason`（300字符）、`context`（1500字符）。NPU 原有磁盘生产者仍兼容。云请求执行前持久扣预算（每日6次、间隔10分钟），进程中断后标记 interrupted、不自动重复付费请求。任务完成不等于模型成功，需看 result。结果最多保留64项，去重不是永久历史账本。

AI 可以通过 API 控制调度和计算功能。网络基础功能 Router/Tunnel 不在这个计算开关入口里，避免一个低内存策略关掉管理链路；网络设置仍由已有 Router/VPN 接口处理。没有开放任意 shell、任意可执行文件路径或注册新进程的 HTTP 接口。

## 内存与守护

- 可用内存低于1.5GiB、Node RSS到220MiB、或可用PSI some avg10达到5：停止新计算任务。
- 可用内存低于1GiB或RSS到280MiB持续两次采样：结束本任务云Worker、停止NPU循环；保留Router/Tunnel。恢复需要连续三个正常样本。
- 核心指标读失败时禁止新计算；缺失PSI单独标记 unavailable。系统无PSI不伪造0。
- 独立的旧 `rkllm-chat` 不由此控制层随意杀掉。要真正卸载原生模型内存，需要将其纳入明确的功能生命周期管理。
- systemd 限RAM 320MiB、Swap 0、CPU总额2核，保持与主进程子进程同cgroup。`Restart=always`、45秒watchdog、10秒重启间隔；人工 `systemctl stop` 仍可停止。

“不死”表示可观测、可恢复，不保证硬件故障、系统停机或持续资源不足时永远正常服务。Worker重试有上限，关键线程故障交由整个unit回收原生子进程再恢复。诊断日志当前文件512KiB，保留3个轮转文件；不是无限增长的对话历史。

## 添加功能

1. **TypeScript 功能**：新增 Worker 入口，在组合根的 `ModuleRegistry` 注册 `name/entry/heapMb/essential/enabled/consumes/produces`，复用Supervisor；不得启动第二个Node。
2. **原生功能**：在代码中显式注册 `ExternalProcessAdapter`（见gateway README），以stdin/stdout JSONL收发有界消息。adapter负责自己创建的进程组、超时、速率和退出；默认没有启用额外程序。
3. **新协议**：在gateway增加校验转换器，再订阅统一消息类型；不要让协议代码直接调用其它业务模块。
4. 新模块不应在被导入时启动进程。先注册，再按期望状态启动；测试与部署分别记录。

本轮单元测试不代表CSI已采集。硬件验证以仓库 `docs/evidence/` 的实际记录为准。
