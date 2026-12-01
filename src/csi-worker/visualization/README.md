# 真实 CSI 单帧图

`data/sample-001-matrix.csv` 来自 2026-11-28 板端实际采集；共 104 行数值，2 RX × 1 TX × 52 tone。原始文件 SHA256、解码来源和限制见 [独立解码报告](../../../docs/evidence/csi-review/real-sample-decode.md)。这里不保存原始头部中的设备标识。

生成：

```bash
MPLCONFIGDIR=/tmp/astra-csi-matplotlib python3 src/csi-worker/visualization/render.py
```

使用现有 Python、NumPy、Matplotlib；本次版本写在 `output/provenance.json`，未安装新依赖。中文字体优先本机 STHeiti，其他平台需要已有 Noto Sans CJK SC。不同字体/绘图库版本可能改变图形字节，不宣称跨环境位级一致；CSV 哈希固定校验。

输出：

- `output/csi-single-frame.png`：3200 × 2200，适合直接展示。
- `output/csi-single-frame.svg`：矢量图，字体转路径。
- `output/index.html`：完全自包含；切换 RX 0 / RX 1、下载当前 SVG，无 CDN、网络请求或数据上传。
- `output/provenance.json`：数据来源及图形文件哈希。

图中幅度为 `sqrt(real²+imag²)`，相位为 `atan2(imag,real)`，相位没有展开或校准。I/Q 图逐点绘制原始复数值。NOHT20 的相对子载波映射遵循固定 IAX 上游，DC 位置没有样本，不补零或插值。曲线只连接相邻观测点，没有平滑。

横轴排序的具体依据：固定 SHA `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21` 中 [subcarrier.m 第 90–92 行](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/matlab/subcarrier.m#L90) 为 NOHT20 传入 `(26, [1:26], [7,21])`；同文件第 63 行 `union(-pos_data_pilot_subcs, pos_data_pilot_subcs)` 产生升序 `[-26…−1, 1…26]`，第 64/83 行保存 CSI 索引。[iaxcsi.m 第 163–164 行](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/matlab/iaxcsi.m#L163) 将 `get_csi` 顺序读取的向量赋到这些索引。图明确标为 **IAX mapping**；不是仅凭 52 点猜测，也不是对所有 Intel 固件作独立物理校准保证。

这是一帧频域数据，不能据此画时间热力图、推断人体活动/距离/设备身份或宣布稳定性。后续若增加多帧，应保留每帧来源及顺序依据；没有可信时刻只能使用采集序号轴。

## 独立窗口多帧视图

`data/captures.json` 为实际文件清单。每行明确窗口、CSV 和去标识摘要，`render_multi.py` 检查所有帧的维度和 NOHT20 条件后生成：

```bash
MPLCONFIGDIR=/tmp/astra-csi-matplotlib python3 src/csi-worker/visualization/render_multi.py
```

输出 `output/csi-multi-frame.png/.svg` 和自包含 `output/dashboard.html`（单帧/多帧切换）。两路 RX 使用同一原始幅度色标，热力图每行对应一个实际文件，独立窗口间绘制分隔线；不插值或补帧。下图比较清单最后两个实际文件的幅度差，包含窗口标识，不当作运动检测。`captures-provenance.json` 保存逐帧原件与 CSV 哈希。

多帧横轴将 52 个实际 tone 紧邻排列，`−1 | +1` 是两个存储位置之间的标签，没有填造 DC 样本。未确认的 wall clock 或间隔绝不用于纵轴。

## 板端 18 个单帧总览

`data/trial-samples.json` 汇总 2026-11-28–29 的 18 个去标识单帧：11 个 NOHT `2×1×52`、7 个 HT `2×2×56`。数据来自板端私有原始样本，只保留 I/Q 矩阵、维度、速率和原始 SHA256；不含 MAC、SSID、凭据或原始 header。

```bash
MPLCONFIGDIR=/tmp/astra-csi-matplotlib python3 src/csi-worker/visualization/render_trials.py
```

输出：

- `output/csi-trial-overview.png`：3600 × 2400，26 次试验的漏斗 + 18 个样本的两路 RX 热力图。
- `output/csi-trial-overview.svg`：矢量图，字体转路径。
- `output/trial-overview-provenance.json`：输入 JSON、18 个原始样本 SHA256 和输出文件哈希。

图中每一行是一个独立驱动加载窗口，不是时间序列；同一色标，不逐行归一化。26 个窗口里 18 个有单帧样本，17 个有计数文件且 `headers=1`，没有连续流。只画 TX0；HT 样本的第二个 TX 流未展开。NOHT/HT 的 tone 映射不同，横轴是存储序号，不做重采样；NOHT 的 52 个 tone 后 4 列为空位，不是补零。未校准，不推断距离、活动或身份。

## 同加载连续 CSI 时序热力图与 2×2 归因（2026-12-01）

`data/continuous-fw71.json` 汇总 2026-12-01 在切换至官方 `iwlwifi-ty-a0-gf-a0-71.ucode`（`71.058653f6.0`）后取得的去标识连续样本与 2×2 单变量对照数据（总计 129 个唯一 `.csiraw` 的 I/Q 矩阵与原始文件 SHA256，不含 MAC、IP、SSID 或原始 header）：

- `apfw71ps1`：同一次驱动加载、AP 热点共存下的 **64 个连续帧**（NOHT20 `2×1×52`）；
- `fw71ps1b`：同一次驱动加载 10.2 秒窗口内的 **48 个连续帧**（HT20 `2×2×56`）；
- `iso_fw71ps2`：默认 `power_scheme=2` 下 8 秒 AP 窗口内的 **16 个连续帧**（NOHT20 `2×1×52`）；
- `iso_fw72ps1`：原厂 `72.a764baac.0` + `power_scheme=1` 对照下的 **1 个单帧**（锁死复现）。

```bash
MPLCONFIGDIR=/tmp/astra-csi-matplotlib python3 src/csi-worker/visualization/render_continuous.py
```

输出：

- `output/csi-continuous-fw71.png`：3600 × 2480，上方展示 2×2 单变量归因与驱动分发核对指标，下方并排展示 AP 共存 64 帧（RX0/RX1）与 HT20 连续 48 帧（RX0/RX1，TX0）的同加载时序热力图。
- `output/csi-continuous-fw71.svg`：矢量版，字体转路径。
- `output/continuous-fw71-provenance.json`：输入 JSON 与输出图像 SHA256 清单。

纵轴严格使用同一次驱动加载内的真实保存帧序号（`#1..#64`、`#1..#48`），不做时间重采样、不补帧、不逐帧归一化；四幅热力图共用同一原始幅度色标。
