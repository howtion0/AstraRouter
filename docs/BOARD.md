# 板卡实测基线

## 2026-12-23 最新复核

通过 Mac 直接 SSH 重新登录板端，`uname -r` 仍为 `6.1.99-rk3576`，`MemTotal=3988672 KiB`、`MemAvailable=2497280 KiB`、SwapTotal=0。AX210 已安装且 `wlan0` 运行 2.4 GHz 信道 6 / NOHT20 AP，原厂固件 `72.a764baac.0`，`amsdu_size=0`，`astra-runtime.service` active。12 月 1 日连续采集试验的候选模块、API 71 固件及三组恢复标记仍存在。板端时钟本次显示 2025-05-30，联网 TLS、跨设备日志时间比较前应重新校时。[FW71 复核](evidence/csi-review/FW71-VERIFICATION.md)

## 2026-11-28 历史基线

核查时间：2026-11-28 00:04（UTC+08:00）。通过 `ssh astra-board` 只读核查。

| 项目 | 实测值 |
| --- | --- |
| 设备树 model | EmbedFire LubanCat-3 |
| SoC / 架构 | RK3576 / aarch64 |
| 系统 | Debian GNU/Linux 12 (bookworm) |
| 镜像 BUILD_INFO | root@dev120.embedfire.local Thu Aug 14 08:53:43 CST 2025 |
| 运行内核 | `6.1.99-rk3576` |
| MemTotal | 3,988,672 KiB，约 3.80 GiB |
| 当时 MemAvailable | 2,612,184 KiB，约 2.49 GiB；动态值 |
| 内存容量判定 | 启动固件/内核识别约 4 GB，不是此前口述的 8 GB |
| 管理网口 | `eth0`，DHCP 地址 `10.42.76.124/24` |
| 无线设备 | 未检测到；用户确认 AX210 尚未安装 |
| 内核 headers | `/usr/src/linux-headers-6.1.99-rk3576` |
| 模块构建链接 | `/lib/modules/6.1.99-rk3576/build` 指向上述目录 |
| Module.symvers | 文件存在；尚不能据此声称外部模块编译/加载通过 |

默认启动目标是 `graphical.target`，但 `display-manager` 不活跃；当前按无头方式运行。仅凭这些信息不能断言所刷镜像必定是官方 Lite 发行包。

## 既有 LLM 服务

- `rkllm-chat.service` 已运行，核查时 PID 为 `1074`。本任务没有停止它。
- 既有后端绑定 `127.0.0.1:8080`；`GET /api/version` 实际返回 `0.0.0-rkllm`。
- 前序实测 `/api/ps` 显示加载模型 `Qwen2.5-1.5B-rk3576-w4a16`；runtime 1.2.3、RKNPU driver 0.9.8。
- `/v1/chat/completions` 的现有实现返回 SSE。兼容适配应实际测试，不能因为路径相同就断言兼容全部 OpenAI SDK 行为。
- 前序进程 RSS 约 1.17 GiB，本次 service `MemoryCurrent=2185609216` 字节，约 2.04 GiB。cgroup 计数含文件缓存等，两者不能相加。

已发现八种标为 RK3576 的模型：Qwen2.5 1.5B / 3B、DeepSeek-R1-Distill-Qwen 1.5B、Llama 3.2 1B Instruct、TinyLlama 1.1B Chat、InternLM2 1.8B、Gemma 2B、ChatGLM3 6B。部分位于两个目录的副本不算新模型；这些文件存在不代表都已验证推理。另有文件名标为 RK3588 的模型，不计入本板可用模型。

## 无线与内核约束

前序检查显示 `CONFIG_CFG80211=y`、`CONFIG_MAC80211=y`、`CONFIG_IWLWIFI=m`、`CONFIG_IWLMVM=m`。不能直接运行替换整套无线栈的脚本，也不能混用针对不同内核构建的模块。

IAX 官方基线针对 5.15.x，其安装脚本检查该版本；本板为厂商 6.1.99。IAX 支持 AP 收集关联客户端上行 CSI 的路线值得评估，但尚未完成移植或板端验证。来源：[IAX](https://github.com/fflq/iax)、[版本检查脚本](https://github.com/fflq/iax/blob/main/iwlwifi/setup.sh)。

本板默认 `iptables` 指向的 nft 后端报告内核协议不支持，而 `iptables-legacy -S` 与 NAT 表查询成功。Router 应局部选择适配后端，不能擅自改变全局 alternatives。
