# CSI 连续采集诊断与突破记录

更新：2026-12-23 复核 12 月 1 日突破结果。**同一次驱动加载内的连续多帧 CSI 采集与 AP 热点共存均已实机打通**。对照确认 API 72 固件在现有驱动组合下只能采集一帧，切换至官方 **`iwlwifi-ty-a0-gf-a0-71.ucode`（`71.058653f6.0`，`release/core68::058653f6`）** 后，保持原厂 `iwlwifi.ko`、`rx_queues=9` 与 `amsdu_size=0`，AP 与 HT20 monitor 均取得连续可解码 CSI 流。129 个样本已重新解码确认。[固定来源与复核报告](FW71-VERIFICATION.md)

## 2026-12-01 单变量 2×2 归因与连续采集实测矩阵

全部试验均在 LubanCat-3 / RK3576（`6.1.99-rk3576`）上使用既有窄移植候选模块 `iwlmvm.ko`（SHA256 `68d0a530...`）与原厂 `iwlwifi.ko`（`rx_queues=9`）执行，挂载 180 秒 `systemd-run` 自动回滚定时器，仅在受控窗口内通过临时 `firmware_class.path` 加载官方 `71.ucode`（SHA256 `a4a0c77a84f9bb279c5b4e83a8949073f4a93f248fcfff90ff2147ac658eba95`，位于原厂 `UCODE_API_MIN=39..MAX=72` 支持范围内），加载完成后立即恢复全局固件查找路径。

| 试验窗口 | 固件版本 | `power_scheme` | 无线角色 | 驱动计数（单次加载内） | 独立解码结果 |
| --- | --- | :---: | --- | --- | --- |
| 前序 26 轮基线 | `72.a764baac.0` / `72.daa05125.0` | `2`（默认） | AP / Monitor | `headers=1` 后停止产生后续通知 | 每窗口仅 `1` 帧 |
| `iso20261201-fw72ps1` | `72.a764baac.0` | `1`（CAM） | AP 共存（8s） | `headers=1 chunks=2 sent=1 invalid=0 rx_enqueued=3 rx_dispatched=3` | **`1` 帧（仍锁死）** |
| `iso20261201-fw71ps2` | `71.058653f6.0` | `2`（默认） | AP 共存（8s） | `headers=16 chunks=32 sent=16 invalid=0 rx_enqueued=48 rx_dispatched=48` | **`16` 帧（16 个唯一 SHA256，`2×1×52`）** |
| `fw71ps1b-20261201` | `71.058653f6.0` | `1`（CAM） | 纯监听 HT20（10.2s，信道 11） | `headers=48 chunks=192 sent=48 invalid=0 rx_enqueued=240 rx_dispatched=240` | **`48` 帧（48 个唯一 SHA256，`2×2×56`）** |
| `apfw71ps1-20261201` | `71.058653f6.0` | `1`（CAM） | **AP 共存（15s，信道 6 关联客户端）** | 打满用户态采集器单轮上限 `64` 帧 | **`64` 帧（64 个唯一 SHA256，`2×1×52`）** |

去标识计数、回滚核验记录与 129 个样本的 SHA256 清单位于 [`src/csi-worker/native/reviewed-20261128/evidence/`](../../../src/csi-worker/native/reviewed-20261128/evidence/)：
- [`fw71ps1b-stats-after.txt`](../../../src/csi-worker/native/reviewed-20261128/evidence/fw71ps1b-stats-after.txt)、[`fw71ps1b-rollback.log`](../../../src/csi-worker/native/reviewed-20261128/evidence/fw71ps1b-rollback.log)
- [`apfw71ps1-capture.log`](../../../src/csi-worker/native/reviewed-20261128/evidence/apfw71ps1-capture.log)、[`apfw71ps1-rollback.log`](../../../src/csi-worker/native/reviewed-20261128/evidence/apfw71ps1-rollback.log)
- [`iso20261201-stats-fw72ps1.txt`](../../../src/csi-worker/native/reviewed-20261128/evidence/iso20261201-stats-fw72ps1.txt)、[`iso20261201-stats-fw71ps2.txt`](../../../src/csi-worker/native/reviewed-20261128/evidence/iso20261201-stats-fw71ps2.txt)、[`iso20261201-rollback.log`](../../../src/csi-worker/native/reviewed-20261128/evidence/iso20261201-rollback.log)
- [`fw71-continuity-samples.sha256`](../../../src/csi-worker/native/reviewed-20261128/evidence/fw71-continuity-samples.sha256)
- 连续帧时序热力图与 2×2 归因可视化：[`csi-continuous-fw71.png`](../../../src/csi-worker/visualization/output/csi-continuous-fw71.png) · [`csi-continuous-fw71.svg`](../../../src/csi-worker/visualization/output/csi-continuous-fw71.svg)

## 固件版本对照与机制分析

1. **为什么此前只有 `rmmod iwlmvm && insmod iwlmvm.ko` 才能再出 1 帧，而 `enabled 0→1` 无效**：
   - 首帧发出后，后续 `CHEST_COLLECTOR_FILTER_CONFIG_CMD` 同步应答（`last_rc=0`）仍经同一默认队列 `rxq[0]` 正常返回，同时段普通 Wi-Fi 收发零丢包、`rx_enqueued == rx_dispatched`，证明主机侧 PCIe DMA 环、MSI-X 中断、`rxb_steal_page` 页回收与 `mvm->mutex` 均未卡死。
   - 实验观察是 `72.ucode` 在首帧后停止产生已知 CSI 通知，重新写入 `enabled 0→1` 无效，而重载 MVM 后可以再获得一帧。CHEST/CSI 固件内部槽位或状态机异常是可能解释，尚无闭源微码内部状态证据确认具体故障点。
   - 换用官方 `71.058653f6.0`（`release/core68::058653f6`，TLV 同样声明 `capability91=true`、`CSI_CHUNKS_NOTIFICATION` 版本 `2`）后，同一候选 `iwlmvm.ko` 在 `power_scheme=2` 与 `power_scheme=1` 下均立即恢复连续多帧输出，且硬件 `ftm` 320 MHz 计数在单次会话内连续单调递增。
2. **前序单队列 MSI 试验（`msi-20261129`）**：PNVM 加载超时，未到达实际采集。`mvm/fw.c` 和 `pcie/rx.c` 的初始化与中断处理顺序提供可能的代码解释，未执行专门的板端验证。API 71 已在原厂 9 队列 MSI-X 下通过连续采集，因此后续沿用 MSI-X。

## 前序历史排除项（2026-11-29 记录保留）

| 候选原因 | 结论 | 依据 |
| --- | --- | --- |
| AP 角色特有 | 排除 | `72.ucode` 下纯 monitor 同样仅 1 帧；`71.ucode` 下 AP 与 monitor 均连续出帧 |
| 用户态丢帧 / 绘图漏画 | 排除 | 驱动入口 `rx_common_headers/chunks` 与 `enqueued/dispatched`、`sent` 完全一致 |
| 缺少逐帧固件 ACK / credit | 排除 | IAX 与 FeitCSI 完成路径均无逐帧固件确认命令 |
| page 生命周期 / async 释放错误 | 排除 | `rxb_steal_page`/`__free_pages` 引用计数对称，连续 48/64 帧无 `alloc_fail` 或泄漏 |
| PHY 初始化顺序 | 对本目标无效 | AX210 `tx_with_siso_diversity=false`，移动 `iwl_send_phy_cfg_cmd` 为 no-op |
| 完整 Intel backport 直接并存 | 不可直接并存 | 与内建 `cfg80211=y`/`mac80211=y` 存在同名 `ieee80211` 类与 `nl80211` 冲突 |

## 当前恢复状态与尚未完成的工程边界

- 所有实机试验结束后均已自动回滚并核验恢复原厂 `iwlwifi.ko` / `iwlmvm.ko`、原厂固件 `72.a764baac.0`、`amsdu_size=0` 与 `AstraRouter-Test` 热点运行；尚未修改 `/lib/modules`、`/lib/firmware` 或开机持久配置。
- 原始 `.csiraw` 与含设备标识的私有文件仅保存在本机 `0700` 私有目录 `~/Library/Caches/AstraRouter/board-20261201/`，不进入 Git。
- **下一步待完成项（未实测前不标为通过）**：
  1. 将受控 `71.ucode` + 候选 `iwlmvm.ko` 连续采集流接入 Node 侧 `src/csi-worker`（有界环形缓冲、限频与启停生命周期）；
  2. 在 `71.ucode` AP 共存开启连续 CSI 期间，单独实测关联手机的并发 HTTPS、吞吐（iperf3）、时延及长时间运行内存余量；
  3. FTM 测距仍未实现与验证。
