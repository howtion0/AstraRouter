# 验收规则与基线

记录建立于 2026-11-28（UTC+08:00）。以下基线不能代替本次新代码的测试报告。

## 已有证据

| 项目 | 状态 | 范围 |
| --- | --- | --- |
| Mac → Kali → RK3576 SSH | 通过 | 本次重新登录 |
| Mac → RK3576 直接 SSH（2026-12-23） | 通过 | 使用板端附加 LAN 地址，Kali 转发 IP 数据包，板端 `SSH_CONNECTION` 确认 Mac 源地址；未使用 SSH 跳板。 |
| Windows → Kali → RK3576 SSH | 前序通过 | 同一开发会话已有真实结果 |
| 板卡系统与内存核查 | 通过 | 见 BOARD.md |
| 既有模型服务 `/api/version` | 通过 | HTTP 元信息请求，非新增推理验收 |
| 既有模型服务 | 已恢复运行 | 原生诊断期间曾受控停止并自动恢复；见 integration/NPU-RESULT.md，不再沿用旧 PID |
| AX210 / AP / CSI / FTM | **AX210 枚举、AP、同加载连续 CSI（AP 共存 64 帧 + HT20 48 帧）通过**；FTM 未通过 | `71.058653f6.0` 官方固件解决 `72.ucode` 首帧后锁死，保持 `rx_queues=9` 原厂 core；持续 CSI 下 AP 吞吐与 FTM 仍未验证 |
| 长期使用反馈与日志复核（2026-12-23） | 用户反馈约两周运行无问题；当前两项核心服务 active、NRestarts=0，当前无线错误/丢弃为 0 | 板端时间错误，当前 uptime 约 80 分钟，历史保留记录不足以独立验证完整两周。[日志复核](evidence/csi-review/LONG-RUN-20261223.md) |
| Router | 板端8项测试/API通过；真实手机Wi-Fi、DHCP、DNS、NAT及HTTPS通过 | iPhone DHCP 通过；出口修复后小米 ADB 实测10.77.0.105，蜂窝关闭且绑定Wi-Fi源地址，Example/百度HTTPS200、TLS校验0，网关3次ping零丢包 |
| Pi SDK / DeepSeek | 板端文本调用通过 | HTTP200，ASTRA_OK；非工具执行 |
| NPU | 构建/策略测试通过；推理决策未通过 | 完整 skills 超时，原生复测出现 unknown shape；保留记录兜底 |
| 统一Node宿主 | Router/NPU/WireGuard/CSI 状态线程启动通过 | 38项板端测试；约107MiB RSS；经 Windows TLS 转发真实云队列调用通过 |
| WireGuard | 用户态后端实测通过 | 隔离握手/传输；Windows模拟hub握手、Mac经Win访问SSH/UI；公网及家庭转发未验 |

## 新代码必须分别验收

1. **板端构建**：记录源码 commit 或树哈希、Node/TypeScript/SDK 版本、构建命令和退出码。Mac 的类型检查不能代替它。
2. **Router 管理界面**：页面与 API 正常、未认证修改被拒绝、配置校验、密码不回显/不写日志、错误清楚且不影响既有上游。
3. **Router 进程**：正常停止清理、异常退出恢复、已有 SSH 与模型服务不受影响。服务重启测试不等于机器重启测试。
4. **真实网络功能**：实际客户端 DHCP 获取、DNS、NAT 上网、Wi-Fi 连接与吞吐。隔离 network namespace 测试只能标“隔离有线测试”，不能算真实无线通过。
5. **配网恢复**：上游未配置、无线硬件缺失、上游恢复分别测试；不能因一个云 API 故障就断开已有 AP。默认路由存在不等于互联网已通。
6. **Pi / DeepSeek**：确认调用经过 Pi SDK，保存不含凭据的模型 ID、状态、耗时、有限输出与失败原因；未完成工具调用测试时只标文本调用通过。
7. **内存**：采集安装前后 MemAvailable、各服务 cgroup MemoryCurrent/Peak、RSS/PSS；说明是否包含子进程、文件缓存、hostapd、dnsmasq、代理核心。50 MiB 目标不得以只测 UI 或漏算后端实现。
8. **Git**：凭据排除、源码与板端验收版本对应、保留现有远端历史，推送后核对远端 commit。

## 旧编译环境结果

前序 Kali Pi 任务生成过最小 C/C++ AArch64 产物，以及官方 DTS 经独立 cpp+dtc 编译的 DTB。后者不等于完整内核 Kbuild/dtbs 或板端启动验收。hello.ko 当时未完成；此后发现板端匹配名称的 headers 与 Module.symvers，仍需单独完成构建与兼容性验证，不能自动改成“通过”。

本阶段未刷机、改启动分区或加载实验 CSI 驱动。驱动替换前先完成匹配源码基线、产物核验与回滚准备，保持有线管理通道。

原始集成证据：[runtime](evidence/runtime/)，含板端构建测试、统一宿主HTTP测试、早期Pi调用通过和后续线程调用失败记录。不能删除失败记录来代替网络恢复。

2026-11-28 小米 ADB 真实联网证据：[手机结果](evidence/wifi/xiaomi-adb-network.json)、[板端转发计数](evidence/wifi/xiaomi-board-forwarding.log)。当前连接为2.4GHz legacy，54Mbps为连接速率而非实测吞吐；尚未做大流量或长时间稳定性验收。
