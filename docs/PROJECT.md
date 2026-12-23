# AstraRouter

名称由用户于 2026-11-27 确认。管家简称 **Astra**。

理念来自宫泽贤治《银河铁道之夜》和《小王子》：连接远方，照料身边。后一句是工作标语，尚未作为品牌宣言单独确认；名称未做商标或域名查重。

## 开发约定

- 本地源码：`/Users/howtion/AstraRouter/`。Mac 用于编辑、下载中转与 Git 操作。
- 主要构建、调试、验收环境：RK3576 板卡。仅本机检查通过不等于板端通过。
- Git 远端：`git@github.com:howtion0/AstraRouter.git`。
- 所需外部文件先在 Mac 下载，记录来源和校验值，再传板。板端现有文件不必绕经 Mac。
- 业务代码优先 TypeScript；复用的 Linux 工具、脚本和第三方项目保留原语言与许可。
- 密钥、密码、代理凭据、运行时状态不进入 Git、交付日志或源码。

## 模块边界

无线感知聚焦无需手机安装测距 App 的 CSI。FTM 已从产品范围和运行时接口移除。

用户定义的目录为 `setup`、`router`、`tailscaled`、`controller`、`csi-worker`、`npu-worker`、`agent-worker`。

当前已整合单Node进程＋Worker线程；详细实现状态以README和VALIDATION为准。模块目录存在不代表硬件功能已通过。

- `router`：linux-router 后端、小型网页管理、配网、DHCP/DNS、NAT 与网络状态。不是整套 OpenWrt/LuCI 移植，也不使用虚拟机。
- `csi-worker`：AX210 已安装并完成原生连续 CSI 与 AP 共存试验。Node Worker 当前提供预检，连续原生流接入待完成。
- `npu-worker`：已通过Pi SDK适配接入现有 RKLLM 服务；不重复加载同一模型。
- `agent-worker`：Pi Agent Core 与云模型接口；不会复制其他 Pi 实例的认证配置。
- `tailscaled`：当前提供内核WireGuard能力探测与离线模板；它不是业务消息总线。
- `controller`：统一管理各模块Worker线程与持久化唤醒队列；不参与家庭上网报文转发。
- `setup`：初始化与服务安装。systemd 负责进程生命周期。

Router 与 Agent 的验证应分开记录。透明代理、自动配网、真实无线接入与 CSI 也应分别验收，不能用网页成功代替无线或转发成功。
