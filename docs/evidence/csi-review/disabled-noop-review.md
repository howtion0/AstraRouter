# CSI 重复关闭语义独立复核

日期：2026-11-28。只读代码复核；本复核者未修改驱动源码、未加载模块、未改变板端 AP。

## 上游依据

固定 IAX 提交 `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21` 的 [mvm/debugfs.c](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/mvm/debugfs.c#L2132) 中，`iwl_dbgfs_csi_enabled_write` 明确规定：disable → disable 不发固件命令；enable → enable 重置 timer/count。当前移植试验的初始 `enabled=0` 此前仍会发送默认 flags=6，这与原流程不同。

恢复初始关闭的 no-op 是有源码依据的单变量试验；尚不能据此认定它是只能采到一帧的根因。

## 安全条件

建议只在 debugfs enabled 写入口、持有 `mvm->mutex` 且通过 shutdown 检查后跳过命令，并同时满足：

1. 本次请求关闭。
2. 当前软件 ENABLE 位已清除。
3. `csi_last_config_rc == 0`。
4. `csi_last_config_flags` 的 ENABLE 位也已清除。

初始零初始化的 last_rc/last_flags 满足条件，因而仍不会发送多余的默认 flags=6。发送过成功关闭命令后，重复关闭同样可以跳过。

仅第 3 条不足：session deadline 在固件暂不可运行时可能只清软件 ENABLE，没有调用发送函数；restart 也会清软件 ENABLE。此时 last_rc 可能仍是上一次成功启用的 0，不能把它解释为已成功停止。增加第 4 条避免这类状态被误判。保守多发送一次停止，优于在不确定状态取消必要的停止尝试。

失败 enable 可能已经被固件处理但 ACK 未返回，失败 stop 也不能当作停止成功。两者都应保留 last_rc 非零状态，后续关闭仍走真实发送；受控试验遇到这类错误应直接使用已有独立回滚，不持续采样。

## 生命周期边界

- no-op 只用于 debugfs 重复关闭；不要放到低层 `iwl_mvm_send_csi_cmd`，避免覆盖 host expiry 或其他必要停止。
- 跳过发送时可以在相同 mutex 下清理 partial 状态并非同步取消 session work；已进入等待 mutex 的 work 会在取得锁后看到 ENABLE 已关闭。不能在该锁内使用 cancel_sync。
- shutdown 已先拒绝 debugfs 写入；free 的接口回收、清标志及锁外同步取消工作项继续按原路径执行，不依赖用户再写一次 0。
- enable → enable 继续发送命令并在成功后刷新 host deadline，不应随本次修改一起变成 no-op。
- 仍需保留独立 systemd 试验截止及恢复原驱动机制。软件 disabled、host_stops 增加都不独立证明固件停止。

## 验收观测

新加载的试验应记录初始 `config_sends=0`；写一次 `enabled=0` 后仍为 0。首次 enable 后计数增加，命令返回成功才开始采样。关闭时应观察 `last_rc=0`、last_flags 清 ENABLE、requested_enabled=0，并记录实际原始 header/chunk/sample 数。后续重复关闭不应再次增加 config_sends。是否持续多帧只能由真实样本与计数证明，不能由这一静态复核推出。

## 实现复查

重新读取候选确认上述 4 个条件均已实现，判断和清理位于同一 mutex 内，shutdown 检查在其之前。所审查 `csi-control.c` 自算 SHA256：`f47e3495aadd1a0dfac4f16940183de65cd6bbaf10a3450198a25eeab5b63cfa`。这是源码快照校验，不是板端模块或试验通过证明。
