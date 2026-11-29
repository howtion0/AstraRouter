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
