# AX210 CSI 原生实验组件

这是厂商 6.1.99-rk3576 上的有界 CSI 移植，不替换整个无线栈，不修改监管限制。当前不能称为 CSI 已通过：候选 C、ARM64 模块、collector 和坏包测试已完成；板端受控加载后能取到真实 CSI 单帧（272 B header + 416 B payload，2 RX × 1 TX × 52 tone），但**同一次加载内没有第二帧，连续采集未通过**。

2026-11-29 的对照结果：三次显式 `0→1` rearm 只有第一轮产生事件；纯 monitor（非 AP）同样只有一帧，因此不是“AX210 同时当热点”特有；临时单队列 MSI 在 PNVM/INIT ucode 阶段超时，未进入采集。完整 Intel backport 不能与板内建 `cfg80211`/`mac80211` 并存。原因尚未定位，当前没有可部署的连续 CSI 方案。每次试验都恢复了原厂 core/MVM、固件 `72.a764baac.0`、`amsdu_size=0` 和原热点。详细证据与边界见 [reviewed-20261128/STATUS.md](reviewed-20261128/STATUS.md) 和 [连续采集状态](../../../docs/evidence/csi-review/CONTINUITY-STATUS.md)。

- `reviewed-20261128/source/`：完整 iwlwifi 子树的可复现候选源码；不是完整内核 SDK。
- `reviewed-20261128/patches/`：相对固定厂商 commit 的独立补丁。
- `reviewed-20261128/artifacts/`：真实 ARM64 构建的 ko 与 SHA256；禁止按文件存在推断硬件验收通过。
- `reviewed-20261128/tests/`：实际驱动共享 C 校验逻辑的边界测试。
- `reviewed-20261128/scripts/`：构建、测试及显式维护窗口内的临时加载/自动恢复脚本。
- `reviewed-20261128/evidence/`：构建日志、单帧/多窗口结果、MSI 失败和已排除项；含设备标识的原始日志不在这里。
- `collector/`：无额外库依赖的 Linux generic-netlink C 采集器。只保存不透明 header/data；不猜矩阵格式、距离或活动分类。

控制入口为 `/sys/kernel/debug/iwl-csi/phy*/`，独立于未启用的 MAC80211_DEBUGFS。默认关闭、root-only、有限 count/timeout。原始样本及私有日志不进 Git；仓库不包含固件、API key、Wi-Fi 密码或完整内核寄存器转储。
