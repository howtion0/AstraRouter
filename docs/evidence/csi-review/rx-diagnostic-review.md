# CSI RX 诊断计数独立复核

日期：2026-11-28。仅审查本次新增的七个诊断计数及其输出，不操作板端、不扩展重审既有采集逻辑。

## 发现

初版 `iwl_mvm_rx_common` 使用 `DATA_PATH_GROUP` 判断 CSI header/chunk 通知，但现有 handler 注册于 `LOCATION_GROUP`。这会漏记实际通知，并可能把另一分组的同号命令误当 CSI，无法用于定位 async 丢失。已立即要求实现者把入口判定、short/alloc/enqueue 所使用的共同判断与实际 handler 的 group/id 对齐。配置命令所属分组不等同接收通知分组。

## 并发和生命周期

- 七个字段采用内嵌 `atomic64_t`，跨 IRQ/softirq、workqueue、debugfs 使用 atomic64 操作，没有新增 mvm mutex 获取或动态内存分配。
- 在 `iwl_mvm_csi_init` 初始化，调用发生于 transport configure 之前，不在运行中的 enabled/disabled 切换时重置。
- enqueue 计数在现有 async 队列锁内、list_add 后增加；分配失败及最小长度拒绝走原返回分支，只附加计数。
- dispatch/purge 使用现有 entry 的函数指针判断是否为两种 CSI handler，没有读取额外 payload，没有延长对象生命周期。purge 在释放 entry 前计数。
- stats 使用 atomic64_read，输出数字与固定字段名，无报文、密钥或 MAC；缓冲区扩大到 1024，并继续使用 scnprintf 有界输出。

## 数据解释限制

这些入口计数位于 MVM common notification dispatch，不是 PCIe DMA/固件发包入口；入口只有一帧不独立证明固件只生成一帧，也不能排除更早的 transport 路径问题。

IRQ 可以在 debugfs 持有 mvm mutex 时继续更新 atomic 计数，因此一行 stats 不是七个计数的原子快照。采样停止且队列稳定后，才比较：

- common_headers + common_chunks 与 short + alloc_fail + enqueued。
- enqueued 与 dispatched + purged。

`dispatched` 在 handler 的 mutex 获取前增加，因此意味着 worker 已选择该 entry，不等同 handler 已完成，更不等同 CSI 样本已校验/保存成功。尚在排队或执行的条目可造成暂时差值；应结合 restarts、disabled/version/invalid、raw_headers/chunks 和最终 sent 判断。不能把恢复时 purge 的队列清理直接称为正常运行丢包。

## 最终复查

已重新读取确认入口的四个 group/id 比较都使用 LOCATION_GROUP，与 handler 注册一致。新增 session_start_ns 和 host_stop_ns 使用 ktime_get_ns，在 mvm mutex 下写入/读取；前者是成功 enable 后的 host 会话记录，后者为 host 截止停止尝试开始，并非固件采样/停止完成时间。两者不能替代逐帧接收时间或据以算采样 FPS。

固定格式按所有数字至少20位、带符号字段21位保守估算仍小于1024字节；scnprintf继续提供边界保护。未发现本次计数和时间记录的其他阻断级并发或生命周期问题。未执行编译、模块加载或板端命令。

| 源文件 | SHA256 |
| --- | --- |
| `ops.c` | `290a4b03966b52aa07720cbf85967e4539b5c395ecb2f56d16389dc3b9ed7afd` |
| `mvm.h` | `1d9a917f897a8b293414c1f26b511679fb5702d64cb816bc70f11b881f05bc30` |
| `csi.c` | `e40c175607066629766078cf79f37e44337bf8c711948e6a92e1aca4978c4f7f` |
| `csi-control.c` | `ab87d98e6eef82a27bffe10e0b0f7ca26e44e6688fce28f1de7fe1e27cf90a66` |
