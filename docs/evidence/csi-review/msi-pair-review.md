# MSI 诊断及配对模块独立复核

日期：2026-11-29。只读审查，不加载板端模块。

候选 `pcie/trans.c` 相对官方固定提交 `1eb5e0460564d8092d039e1ea817a7be35900ffd` 的代码差异只有局部静态 bool 参数 `disable_msix`（默认 false、sysfs 权限 0444）及 MSI-X 分配前的条件。开启时跳转到既有 `pci_enable_msi` 路径；原 MSI 失败回退 INTx 行为不变，因此不能凭参数值就宣布 MSI 已启用。`iwl-trans.c` 原初始化接收队列数为 1。

独立比较固定来源目录与候选目录：非 MVM 的 C/header 差异仅 `pcie/trans.c`、`fw/file.h`、`fw/api/datapath.h`。后两者添加 capability 91、interval bit 和 CSI config v1/v2 声明；全源码使用搜索显示 config 对象/sizeof 仅在 `mvm/csi.c` 使用，不被 core 嵌入或作为共享对象访问。`iwl-trans.h`、`iwl-op-mode.h`、`iwl-modparams.h`、`fw/img.h` 与该固定来源逐字节相同。

实现者提供的 `native/reviewed-20261128/evidence/msi-module-symbol-audit.json` 记录：候选 core 相对 stock 的 imports/exports 无增删；两模块 vermagic 与 stock 同为 `6.1.99-rk3576 SMP mod_unload aarch64`；候选 MVM 所需 iwl 符号均由候选 core 提供。该证据与源码差异检查互补，不能互相替代。

加载脚本保留有界回滚、原 wrapper 备份和 stock 文件 hash 校验。运行候选时核验两个模块 srcversion、实际 PCI MSI Enable+ / MSI-X Enable-、rx_queues=1；回滚显式卸载两模块，恢复原 `amsdu_size=0`、原固件版本、参数开关不存在及原 PCI 中断模式，最后才写 restored。三份 MSI shell 的 `bash -n` 通过。

必须保留的限制：没有 CONFIG_MODVERSIONS，符号/vermagic 一致不证明完整结构 ABI；官方固定提交也尚未被证明就是运行 stock 二进制的精确源码。流程先让 stock MVM 短暂初始化候选 core，再替换为同次构建的候选 MVM；这不是全程配对加载。协调者已明确接受此受控窗口，不新增自动 opmode 参数。新增开关没有改变导出结构，源码检查未发现新的共享布局变更，但仍需实际日志证明加载、CSI 结果和原环境恢复。

本次独立复核未发现其他阻断，已通知实现者按协调者授权试验。不是稳定性、兼容性或 CSI 连续采样的通过结论。
