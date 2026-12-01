# 状态：构建与边界测试通过，真实 CSI 尚未通过

2026-11-28：Mac 与 Kali Linux 的 ASan+UBSan 共享 C 重组测试通过，涵盖空写、超长、16/17块、缺块、重复、乱序、总量、token/seq不一致和reset。collector属性解析坏包测试在Linux通过。ARM64模块真实交叉编译通过，vermagic 6.1.99-rk3576 SMP mod_unload aarch64；独立 csi-control 符号已在 ko 中。

实机试验1：modprobe -r 连带卸载 iw l核心依赖，候选 MVM Unknown symbol；自动错误回滚恢复原厂驱动。脚本改为 rmmod 仅卸 MVM。

实机试验2：候选模块加载，但 wiphy_register 因 vendor command.policy 为NULL拒绝注册；没有开启 CSI、没有样本。已回滚原厂驱动/AP。将policy改为VENDOR_CMD_RAW_DATA（doit仍严格拒绝任何非空payload）后重新构建，待复测。

原始完整kernel转储仅保留Mac私有交付目录；仓库保留必要WARN/调用链摘要。禁止将构建成功、合成输入测试或insmod返回0称为CSI真实采集成功。

## 2026-11-29 追加：单帧可采，连续未通过

- policy 修复后候选模块可加载，受控窗口内取得真实 CSI 单帧：272 B header + 416 B payload，704 B 封装，2 RX × 1 TX × 52 tone；样本 SHA256 和独立解码在 `evidence/first-real-sample.json`、`docs/evidence/csi-review/real-sample-decode.md`。
- 同一驱动加载内没有第二帧；三次 `0→1` rearm 只有第一轮产生 header/chunks，后续计数不增加。多次重载各取一帧不能合并为连续流。
- 纯 monitor、信道 11 / HT20、过滤受控 Kali 源地址的对照仍只有一帧；Kali 300/300 个 ping 成功。因此单帧问题不是 AP 角色特有。
- 临时单队列 MSI 在 `Timeout waiting for PNVM load!` 后 `INIT ucode -110`，未进入 CSI 采集；该路线不能作为修复方案。见 `evidence/msi-result.md`。
- 完整 Intel backport 与内置 `cfg80211=y`/`mac80211=y` 存在同名 sysfs class 和 Generic Netlink family 冲突，不能直接并存；见 `docs/evidence/csi-review/intel-backport-coexistence.md`。
- 已排查并排除的候选原因：缺少逐帧固件 ACK、page 生命周期/async 释放错误、PHY 初始化顺序（该 AX210 配置下为 no-op）、纯用户态绘图或丢帧。没有证据把原因归咎于 CPU、内存或 AP 共存。
- 所有试验均恢复原厂模块、固件、`amsdu_size`、MSI-X 和 AP；没有持久改启动/模块配置。**连续采集仍未修复。**

## 2026-12-01 追加：fw71 单变量对照打通同加载连续 CSI 与 AP 共存

- 2×2 单变量对照（`iso20261201`）确认：`72.a764baac.0 + power_scheme=1` 仍为 `headers=1`；切换至官方 `iwlwifi-ty-a0-gf-a0-71.ucode`（`71.058653f6.0`，位于原厂 `UCODE_API_MIN=39..MAX=72` 范围）后，`power_scheme=2`（8s AP 窗口 `headers=16`）与 `power_scheme=1` 均恢复同加载连续采集。
- 同加载连续验收：
  - `fw71ps1b-20261201`（纯监听 HT20，10.2s）：`headers=48, chunks=192, sent=48, invalid=0, rx_enqueued=240, rx_dispatched=240, rx_queues=9`，48 个 `.csiraw` 全部唯一解码（`2×2×56`）。
  - `apfw71ps1-20261201`（AP 热点共存，信道 6 真实关联客户端）：单次加载打满采集器上限 `64` 帧，64 个 `.csiraw` 全部唯一解码（`2×1×52`）。
- 试验结束后均已自动回滚原厂 `72.a764baac.0`、原厂 core/MVM 与 `AstraRouter-Test` AP；尚未配置为开机默认加载。详见 `docs/evidence/csi-review/CONTINUITY-STATUS.md`。

