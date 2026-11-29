# CSI 连续采集诊断状态

更新：2026-11-29。当前结论：**尚未修复连续采集**。

验收必须在同一次驱动加载中得到持续产生的、可解码的多帧 CSI，并记录实际采样时段。多个重载窗口各取一帧不能合并成连续流；纯监听通过也不能代替热点共存验收。

## 本轮有效对照

| 对照 | 实际结果 | 可得结论 |
|---|---|---|
| 临时单队列 MSI | PNVM 加载超时，随后 INIT ucode -110；未进入采集 | 初始化失败，不是一次有效 CSI 采样测试 |
| 纯 monitor，信道 11 / HT20，过滤自有 Kali 源 MAC | Kali 向自家网关 300/300 个 1200 B ping 成功；驱动仅 1 个 CSI 头、4 个分片、1 个用户态样本 | 单帧问题并非仅在 AP 角色下出现 |

纯 monitor 有效运行目录：`/var/lib/astra-csi-trial.puremonitorb-20261129`。CSI 主机采集窗口约 10.046 秒；`rx_common_headers=1`、`rx_common_chunks=4`、`rx_enqueued=5`、`rx_dispatched=5`，RSS CSI 计数为 0，重组错误、分配失败和固件重启计数均为 0。样本为 272 B 头与 896 B CSI 数据。没有足够帧计算持续帧率。

前一次 `puremonitor-20261129` 因 NetworkManager 接管新接口而 EBUSY，未进入采集，不能算零帧对照。后续仅对板端 wlan0 取消自动管理后完成上述有效测试；Kali 上联和路由不变。

## 已排除与未排除

| 候选原因 | 结论 | 依据 |
|---|---|---|
| AP 角色特有 | 排除 | 纯 monitor 同样只有 1 帧；Kali 300/300 个 ping 成功 |
| 用户态丢帧/绘图漏画 | 排除 | 驱动计数 `headers=1`、`chunks=4`、`enqueued/dispatched=5`；原始样本已保存并解码 |
| 缺少逐帧固件 ACK/credit/rearm | 未发现该机制 | 固定 IAX 源码 complete 路径只发用户态事件并释放本地重组缓存，无逐帧固件确认 |
| page 生命周期/async 释放错误 | 未发现本地缺陷 | IAX 与候选使用相同的 `rxb_steal_page`/`get_page`/`__free_pages`；一帧路径无泄漏或提前释放 |
| PHY 初始化顺序 | 对本目标无效 | 该 AX210 配置 `tx_with_siso_diversity=false`，目标函数在 unified firmware 下直接返回 0，移动它是 no-op |
| 单队列 MSI 接收路径 | 未能验证 | PNVM 加载超时、INIT ucode -110，未进入采集；不能据此判断 CSI 路径 |

尚未排除：更早的 transport/PCIe 接收路径、固件是否真的只生成一帧、其他通知 ID 或初始化差异。没有证据把原因归咎于 CPU、内存或用户态绘图。

## 恢复与后续定位

试验均恢复原厂 core/MVM、固件 `72.a764baac.0`、`amsdu_size=0` 和原热点运行方式。没有替换启动分区、持久模块配置或原厂固件文件。

完整 Intel backport 不能直接与本板内置 cfg80211/mac80211 并存，见 [固定源码注册冲突核查](intel-backport-coexistence.md)。下一步对照完整 IAX 固定源码中的固件初始化及接收链路；尚无证据把原因归咎于 CPU、内存或用户态绘图。

原始样本及含设备标识的日志保留在私有诊断目录，公开文档不包含无线凭据或原始 MAC。
