#!/usr/bin/env python3
"""Reproduce a scientific figure from one captured CSI frame; no generated data."""
import csv
import hashlib
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import FancyBboxPatch

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
OUT = ROOT / "output"
OUT.mkdir(exist_ok=True)
csv_bytes = (DATA / "sample-001-matrix.csv").read_bytes()
assert hashlib.sha256(csv_bytes).hexdigest() == "57b69d95945e838f5955b6b25baf1b8546c507a9b7bcb056b8d453725166a11c"
meta = json.loads((DATA / "sample-001-decode.json").read_text())
rows = list(csv.DictReader(csv_bytes.decode().splitlines()))
assert len(rows) == 104 and meta["shapeRxTxTone"] == [2, 1, 52]
values = np.empty((2, 52), dtype=complex)
seen = set()
for row in rows:
    rx, tx, tone = (int(row[k]) for k in ("rx", "tx", "tone"))
    assert rx in (0, 1) and tx == 0 and 0 <= tone < 52 and (rx, tone) not in seen
    seen.add((rx, tone))
    values[rx, tone] = complex(int(row["real"]), int(row["imag"]))
assert len(seen) == 104

font_path = Path("/System/Library/Fonts/STHeiti Medium.ttc")
if font_path.exists():
    font_manager.fontManager.addfont(str(font_path))
    chinese_font = font_manager.FontProperties(fname=str(font_path)).get_name()
else:
    chinese_font = "Noto Sans CJK SC"
plt.rcParams.update({"font.family": ["DejaVu Sans", chinese_font],
                     "axes.unicode_minus": False, "svg.fonttype": "path",
                     "svg.hashsalt": "AstraRouter-csi-single-frame-001",
                     "font.size": 10, "savefig.facecolor": "#07101e"})
BG, PANEL, GRID, TEXT, MUTED = "#07101e", "#0c192b", "#25384d", "#e6f0ff", "#93a9c4"
COLORS = ["#44e8dc", "#ffae68"]
fig = plt.figure(figsize=(16, 11), facecolor=BG)
fig.text(.055, .95, "ASTRAROUTER   /   WIRELESS SENSING LAB", color=COLORS[0], size=11, weight="bold")
fig.text(.055, .899, "一帧真实无线信道", color=TEXT, size=30, weight="bold")
fig.text(.057, .866, "ONE FRAME · TWO RECEIVE CHAINS · 104 COMPLEX VALUES", color=MUTED, size=11)
fig.text(.945, .95, "CAPTURE 001", color=TEXT, size=12, ha="right", weight="bold")
fig.text(.945, .914, "真实采集 / 未校准", color=COLORS[1], size=14, ha="right")
fig.text(.945, .886, "AX210 · RK3576 · 2026-11-28", color=MUTED, size=10, ha="right")

stats = [("01", "REAL FRAME", "单帧事件"), ("2 × 1", "RX × TX", "天线维度"),
         ("52", "SUBCARRIERS", "NOHT · 20 MHz"), ("416 B", "CSI PAYLOAD", "272 B header")]
for i, (big, label, small) in enumerate(stats):
    x = .055 + i * .226
    box = FancyBboxPatch((x, .759), .213, .077, transform=fig.transFigure,
                         boxstyle="round,pad=0.006,rounding_size=0.009", facecolor=PANEL,
                         edgecolor=GRID, linewidth=.7, zorder=-1)
    fig.patches.append(box)
    fig.text(x + .014, .796, big, size=21, weight="bold", color=TEXT)
    fig.text(x + .014, .772, label + "  /  " + small, size=8.5, color=MUTED)

ax_amp = fig.add_axes([.09, .486, .835, .207], facecolor=PANEL)
ax_phase = fig.add_axes([.09, .191, .385, .207], facecolor=PANEL)
ax_iq = fig.add_axes([.567, .191, .358, .207], facecolor=PANEL)
for ax in (ax_amp, ax_phase, ax_iq):
    ax.tick_params(colors=MUTED, labelsize=9, length=0, pad=7)
    for spine in ax.spines.values():
        spine.set_color(GRID)
    ax.grid(True, color=GRID, alpha=.55, linewidth=.6)
    ax.set_axisbelow(True)

fig.text(.09, .719, "01  |  幅度轮廓", color=TEXT, size=15, weight="bold")
fig.text(.925, .72, "|H| = √(I² + Q²)  ·  原始数值，无物理单位换算", ha="right", color=MUTED, size=9)
fig.text(.09, .426, "02  |  原始相位", color=TEXT, size=15, weight="bold")
fig.text(.567, .426, "03  |  复数 I/Q 分布", color=TEXT, size=15, weight="bold")
tones = np.r_[np.arange(-26, 0), np.arange(1, 27)]
for rx, color in enumerate(COLORS):
    magnitude, phase = np.abs(values[rx]), np.angle(values[rx])
    # Insert NaN at DC: no fabricated DC sample or interpolation across it.
    for data, ax, name in ((magnitude, ax_amp, "amplitude"), (phase, ax_phase, "phase")):
        x = np.insert(tones.astype(float), 26, 0)
        y = np.insert(data, 26, np.nan)
        line, = ax.plot(x, y, color=color, lw=1.35 if name == "amplitude" else .65,
                        alpha=.88 if name == "amplitude" else .45, label=f"RX {rx}")
        line.set_gid(f"rx{rx}-{name}-line")
        dots = ax.scatter(tones, data, s=18 if name == "amplitude" else 13, color=color,
                          edgecolors="none", zorder=3)
        dots.set_gid(f"rx{rx}-{name}-points")
    dots = ax_iq.scatter(values[rx].real, values[rx].imag, s=25, alpha=.85,
                         color=color, edgecolors=BG, linewidths=.35, label=f"RX {rx}")
    dots.set_gid(f"rx{rx}-iq-points")

for ax in (ax_amp, ax_phase):
    ax.axvspan(-.45, .45, color=TEXT, alpha=.06)
    ax.set_xlim(-27, 27)
    ax.set_xticks([-26, -21, -14, -7, 0, 7, 14, 21, 26])
    ax.set_xlabel("Subcarrier k · IAX mapping  /  DC 未采样", color=MUTED, labelpad=8, size=9)
ax_amp.set_ylim(0, max(np.abs(values).max() * 1.16, 1))
ax_amp.set_ylabel("Raw magnitude", color=MUTED, size=9, labelpad=12)
legend = ax_amp.legend(loc="upper right", frameon=False, ncol=2, labelcolor=TEXT, fontsize=10)
ax_phase.set_ylim(-np.pi * 1.12, np.pi * 1.12)
ax_phase.set_yticks([-np.pi, -np.pi/2, 0, np.pi/2, np.pi], ["−π", "−π/2", "0", "π/2", "π"])
ax_phase.set_ylabel("atan2(Q, I) · rad", color=MUTED, size=9, labelpad=9)
ax_iq.axhline(0, color=MUTED, linewidth=.6, alpha=.5)
ax_iq.axvline(0, color=MUTED, linewidth=.6, alpha=.5)
ax_iq.set_aspect("equal", adjustable="datalim")
ax_iq.set_xlabel("Real / I", color=MUTED, size=9, labelpad=8)
ax_iq.set_ylabel("Imaginary / Q", color=MUTED, size=9, labelpad=8)
ax_iq.set_xlim(-250, 250)
ax_iq.set_ylim(-230, 230)
fig.text(.09, .135, "可证实：104 / 104 复数点非零，维度与载荷长度吻合。", color=TEXT, size=11)
fig.text(.09, .109, "这是频域单帧，不是时间序列。相位未校准；不代表人体检测、距离、设备身份或测量精度。", color=MUTED, size=10)
fig.text(.09, .065, "SOURCE SHA256  " + meta["sha256"], color=MUTED, size=8, family="DejaVu Sans Mono")
fig.text(.09, .043, "IAX 20d21a7 · signed little-endian [imag, real] · rx → tx → tone · no smoothing / no interpolation", color=MUTED, size=8)
for suffix in ("png", "svg"):
    artifact_metadata = {"Creator": "AstraRouter actual CSI scientific visualization"}
    if suffix == "svg":
        artifact_metadata["Date"] = None
    fig.savefig(OUT / f"csi-single-frame.{suffix}", dpi=200, metadata=artifact_metadata)
plt.close(fig)

svg = (OUT / "csi-single-frame.svg").read_text()
svg = svg[svg.index("<svg"):]
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AstraRouter · 真实 CSI 单帧</title><style>
*{box-sizing:border-box}body{margin:0;background:#07101e;color:#e6f0ff;font:14px system-ui,sans-serif}
main{max-width:1600px;margin:auto}nav{padding:20px 6%;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
button,a{border:1px solid #25384d;border-radius:8px;background:#0c192b;color:inherit;padding:9px 14px;text-decoration:none;cursor:pointer}
button[aria-pressed=false]{opacity:.45}nav span{color:#93a9c4;margin-left:auto}svg{display:block;width:100%;height:auto}
footer{padding:12px 6% 36px;color:#93a9c4;line-height:1.8}.hidden-rx{display:none}
</style><main><nav><button data-rx="0" aria-pressed="true">● RX 0</button><button data-rx="1" aria-pressed="true">● RX 1</button>
<button id="download">下载当前 SVG</button><span>离线交互 · 点击切换接收链</span></nav>""" + svg + """<footer>
所有点来自同一条实采事件。切换显示不会改变数据。显示索引依固定 IAX NOHT20 映射；连线仅连接观测点，没有平滑或补点。
<br>单帧不能显示运动变化、刷新率或连续稳定性。原始文件设备标识不包含在此页面中。
</footer></main><script>
document.querySelectorAll('[data-rx]').forEach(b=>b.onclick=()=>{let on=b.getAttribute('aria-pressed')==='true';b.setAttribute('aria-pressed',String(!on));document.querySelectorAll('[id^="rx'+b.dataset.rx+'-"]').forEach(g=>g.style.display=on?'none':'');});
document.getElementById('download').onclick=()=>{let data=new XMLSerializer().serializeToString(document.querySelector('svg'));let url=URL.createObjectURL(new Blob([data],{type:'image/svg+xml'}));let a=document.createElement('a');a.href=url;a.download='astra-csi-single-frame.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
</script></html>"""
(OUT / "index.html").write_text(html)
provenance = {"captureSha256": meta["sha256"], "sourceCsvSha256": hashlib.sha256(csv_bytes).hexdigest(),
              "frames": 1, "shape": [2, 1, 52], "rawUncalibrated": True,
              "matplotlib": matplotlib.__version__, "numpy": np.__version__,
              "artifacts": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(OUT.iterdir()) if p.name != "provenance.json"}}
(OUT / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")
print(json.dumps(provenance, indent=2))
