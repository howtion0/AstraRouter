# CSI 证据索引

更新：2026-12-01。这里保存去标识的板端结果、源码复核和对照记录；原始 CSI 样本、完整内核转储、Wi-Fi 凭据和原始 MAC 留在私有诊断目录。

## 先读

- [FW71 复核](FW71-VERIFICATION.md)：2026-12-23 独立校验 129 个原始样本、板端状态、官方固件固定提交和产物哈希。
- [长期使用反馈与日志复核](LONG-RUN-20261223.md)：用户两周使用反馈、当前 uptime、核心服务状态、无线计数及日志覆盖范围。
- [连续采集状态与突破记录](CONTINUITY-STATUS.md)：2026-12-01 `71.058653f6.0` 同加载连续采集（AP 共存 64 帧 + HT20 48 帧）、2×2 单变量归因与恢复边界。
- [连续 CSI 热力图与归因图](../../../src/csi-worker/visualization/output/csi-continuous-fw71.png)：同一次加载连续帧矩阵与 2×2 对照可视化。
- [单帧真实样本](real-sample-decode.md)：272 B header + 416 B payload 的独立解码与限制。
- [三次独立窗口](three-window-comparison.md)：三个窗口各一帧，不能合并成连续流。
- [板端原始样本归档](RAW-ARCHIVE.md)：26 个试验窗口、18 个 `.csiraw` 和 11 个历史模块构建的私有缓存清单。

## 实验与对照

| 文件 | 内容 |
| --- | --- |
| [两次窗口对照](two-window-comparison.md) | 首次成功与手机共存窗口的逐点比较 |
| [三次窗口对照](three-window-comparison.md) | 第三帧、rearm 结果与地址角色核对 |
| [MSI 单队列复核](msi-pair-review.md) | 单队列实验的源码/加载设计审查 |
| [监视模式能力](monitor-capability.txt) | `iw phy` 的 AP/monitor/FTM 声明，不等于并存通过 |
| [AP + monitor 计划](monitor-coexistence-plan.md) | 未执行的同 PHY 诊断设计 |
| [固件 A/B 安全复核](firmware-trial-safety-review.md) | 旧 72 固件试验的回滚与边界 |
| `phone-*.log` | 手机流量窗口的原始去标识记录；不代表持续采样 |

## 源码复核

| 文件 | 结论 |
| --- | --- |
| [vendor policy](vendor-policy-review.md) | 已定位第二轮 `wiphy_register` 失败原因并修复 |
| [RX 诊断计数](rx-diagnostic-review.md) | 计数分组、并发和解释边界 |
| [重复 disable](disabled-noop-review.md) | disable→disable 应为 no-op；单变量试验依据 |
| [会话截止](session-deadline-review.md) | jiffies 下溢与生命周期问题已修正 |
| [page 生命周期](page-lifecycle-comparison.md) | 未发现 CSI page 泄漏/提前释放 |
| [PHY 初始化顺序](phy-init-order-review.md) | 对该 AX210 配置是 no-op，不能作为修复 |
| [Intel backport 共存](intel-backport-coexistence.md) | 与内建 cfg80211/mac80211 的注册冲突 |
| [源码角色比较](source-role-comparison.json) | IAX 与候选的数据路径差异摘要 |

## 硬件与恢复

- [PCIe 失联只读诊断](pcie-recovery-20261128/README.md)：卡松动前后的链路、供电和 pstore 证据；不是 CSI 崩溃结论。
- 每次驱动试验的回滚记录在 [native/reviewed-20261128/evidence](../../../src/csi-worker/native/reviewed-20261128/evidence/)；仓库不包含原始固件和完整内核转储。

## 解释边界

单帧只能证明“这条用户态路径能收到一帧可解码数据”。它不能证明连续采样、帧率、AP 共存、距离、身份识别、活动分类或 FTM。任何“已修复”的表述都必须以同一次加载内的持续多帧和可复核计数为前提。
