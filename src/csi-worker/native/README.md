# AX210 CSI 原生实验组件

这是厂商 6.1.99-rk3576 上的有界 CSI 移植。2026-12-01 在原厂 `iwlwifi.ko`、候选 `iwlmvm.ko` 和官方 `71.058653f6.0` 固件组合下，同一次驱动加载获得 AP 共存 64 帧、HT20 纯监听 48 帧和默认节能模式 AP 16 帧。此前 API 72 的单帧现象可在该组合下复现，切换固件版本后恢复连续输出。

2026-12-23 再次核对板端和 129 个原始样本，确认全部样本哈希和矩阵结构正确。历史试验均恢复原厂模块与固件，当前 AP 运行在 `72.a764baac.0`，连续 CSI 尚未接入常驻 Worker。固定固件来源、真实产物哈希、加载时的文件名差异和接力步骤见 [FW71 复核](../../../docs/evidence/csi-review/FW71-VERIFICATION.md)。此前 MSI 初始化失败和 backport 冲突记录仍见 [连续采集状态](../../../docs/evidence/csi-review/CONTINUITY-STATUS.md)。

- `reviewed-20261128/source/`：完整 iwlwifi 子树的可复现候选源码；不是完整内核 SDK。
- `reviewed-20261128/patches/`：相对固定厂商 commit 的独立补丁。
- `reviewed-20261128/artifacts/`：真实 ARM64 构建的 ko 与 SHA256；禁止按文件存在推断硬件验收通过。
- `reviewed-20261128/tests/`：实际驱动共享 C 校验逻辑的边界测试。
- `reviewed-20261128/scripts/`：构建、测试及显式维护窗口内的临时加载/自动恢复脚本。
- `reviewed-20261128/evidence/`：构建日志、单帧/多窗口结果、MSI 失败和已排除项；含设备标识的原始日志不在这里。
- `collector/`：无额外库依赖的 Linux generic-netlink C 采集器。只保存不透明 header/data；不猜矩阵格式、距离或活动分类。

控制入口为 `/sys/kernel/debug/iwl-csi/phy*/`，独立于未启用的 MAC80211_DEBUGFS。默认关闭、root-only、有限 count/timeout。原始样本及私有日志不进 Git；仓库不包含固件、API key、Wi-Fi 密码或完整内核寄存器转储。
