#!/usr/bin/env python3
"""Draw actual frame rows; no temporal interpolation, synthetic frames or attribution."""
import csv
import hashlib
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.colors import LinearSegmentedColormap

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output"
DATA = ROOT / "data"
manifest = json.loads((DATA / "captures.json").read_text())
assert manifest["schema"] == 1 and 2 <= len(manifest["captures"]) <= 64
values, summaries, input_hashes = [], [], []
for c in manifest["captures"]:
    assert Path(c["csv"]).name == c["csv"] and Path(c["summary"]).name == c["summary"]
    b = (DATA / c["csv"]).read_bytes()
    summary = json.loads((DATA / c["summary"]).read_text())
    assert summary["shapeRxTxTone"] == [2, 1, 52] and summary["rateType"] == "NOHT" and summary["bandwidthMHz"] == 20
    rows = list(csv.DictReader(b.decode().splitlines()))
    assert len(rows) == 104
    v = np.empty((2, 52), dtype=complex)
    seen = set()
    for r in rows:
        rx, tx, tone = (int(r[x]) for x in ("rx", "tx", "tone"))
        assert rx in (0, 1) and tx == 0 and 0 <= tone < 52 and (rx, tone) not in seen
        seen.add((rx, tone))
        v[rx, tone] = complex(int(r["real"]), int(r["imag"]))
    assert len(seen) == 104
    values.append(v)
    summaries.append(summary)
    input_hashes.append({"csv": c["csv"], "csvSha256": hashlib.sha256(b).hexdigest(), "captureSha256": summary["sha256"]})
values = np.array(values)
amplitude = np.abs(values)
n = len(values)
windows = [c["window"] for c in manifest["captures"]]
font = Path("/System/Library/Fonts/STHeiti Medium.ttc")
if font.exists():
    font_manager.fontManager.addfont(str(font))
    family = font_manager.FontProperties(fname=str(font)).get_name()
else:
    family = "Noto Sans CJK SC"
plt.rcParams.update({"font.family": ["DejaVu Sans", family], "axes.unicode_minus": False,
                     "svg.fonttype": "path", "svg.hashsalt": "AstraRouter-real-multiframe"})
BG, PANEL, GRID, TEXT, MUTED = "#07101e", "#0c192b", "#25384d", "#e6f0ff", "#93a9c4"
COLORS = ["#44e8dc", "#ffae68"]
cmap = LinearSegmentedColormap.from_list("astra", ["#0c192b", "#184668", "#22a9ad", "#68eed1", "#fff0b2"])
fig = plt.figure(figsize=(16, 11), facecolor=BG)
fig.text(.055, .95, "ASTRAROUTER   /   CAPTURE COMPARISON", color=COLORS[0], size=11, weight="bold")
fig.text(.055, .896, "真实帧 · 分窗口观察", color=TEXT, size=30, weight="bold")
fig.text(.055, .858, f"{n} actual frames  /  {len(set(windows))} capture windows  /  2 RX × 1 TX × 52 tones", color=MUTED, size=12)
fig.text(.945, .925, "无插值 · 无补帧 · 未校准", color=COLORS[1], size=13, ha="right")
fig.text(.945, .887, "行号是展示顺序，不是时间轴", color=MUTED, size=10, ha="right")
axes = []
labels = [c["label"] for c in manifest["captures"]]
for rx, left in enumerate([.13, .59]):
    ax = fig.add_axes([left, .521, .335, .235], facecolor=PANEL)
    image = ax.imshow(amplitude[:, rx], origin="upper", aspect="auto", interpolation="none",
                      cmap=cmap, vmin=0, vmax=float(amplitude.max()))
    ax.set_xticks([0, 12, 25.5, 39, 51], ["−26", "−14", "−1 | +1", "+14", "+26"])
    ax.set_yticks(range(n), labels if rx == 0 else [str(i+1) for i in range(n)])
    ax.set_xlabel("Subcarrier k · IAX NOHT20 mapping", color=MUTED, size=9, labelpad=9)
    ax.tick_params(colors=MUTED, length=0, labelsize=9, pad=8)
    ax.set_title(f"RX {rx}   |   原始幅度", color=COLORS[rx], loc="left", size=15, pad=15)
    for i in range(1, n):
        if windows[i] != windows[i-1]:
            ax.axhline(i-.5, color=TEXT, linewidth=2, linestyle=(0, (4, 4)))
    ax.axvline(25.5, color=TEXT, linewidth=.6, alpha=.35)
    for s in ax.spines.values(): s.set_color(GRID)
    axes.append(ax)
cax = fig.add_axes([.94, .521, .009, .235])
cb = fig.colorbar(image, cax=cax)
cb.ax.tick_params(colors=MUTED, labelsize=8)
cb.outline.set_edgecolor(GRID)
cb.set_label("Raw |H|", color=MUTED, size=9)
fig.text(.13, .465, "每一整行都来自一个实际文件；虚线分隔独立窗口。相同色标，无逐帧归一化。", color=MUTED, size=10)

ax_delta = fig.add_axes([.13, .22, .795, .163], facecolor=PANEL)
last, previous = n-1, n-2
for rx, color in enumerate(COLORS):
    delta = amplitude[last, rx] - amplitude[previous, rx]
    ax_delta.plot(range(52), delta, marker="o", markersize=3, color=color, linewidth=1, label=f"RX {rx}")
ax_delta.axhline(0, color=MUTED, linewidth=.7)
ax_delta.set_xticks([0, 12, 25.5, 39, 51], ["−26", "−14", "−1 | +1", "+14", "+26"])
ax_delta.tick_params(colors=MUTED, labelsize=9, length=0, pad=8)
ax_delta.set_xlabel("Subcarrier k · no smoothing", color=MUTED, size=9)
ax_delta.set_ylabel("Δ raw magnitude", color=MUTED, size=9)
ax_delta.grid(color=GRID, alpha=.6, linewidth=.6)
for s in ax_delta.spines.values(): s.set_color(GRID)
ax_delta.legend(frameon=False, labelcolor=TEXT, loc="upper right", ncol=2)
fig.text(.13, .414, f"幅度差值  |  {labels[last]}  −  {labels[previous]}", color=TEXT, size=14, weight="bold")
relation = "跨窗口比较" if windows[last] != windows[previous] else "同窗口文件顺序比较"
fig.text(.13, .15, f"{relation}：差值可能包含增益、启动条件及无线环境变化；不能直接解释为人体活动。", color=MUTED, size=10)
fig.text(.13, .12, "没有可信逐帧时钟：不标毫秒、不估刷新率、不推断速度或距离。单次连通性测试不代表吞吐性能。", color=MUTED, size=10)
fig.text(.13, .075, f"UNIQUE CAPTURES  {len(set(s['sha256'] for s in summaries))}/{n}    |    Source hashes: see captures-provenance.json", color=TEXT, size=9)
fig.text(.13, .05, "实际原始文件逐帧解码 · 104 complex values / frame · no fabricated samples", color=MUTED, size=9)
OUT.mkdir(exist_ok=True)
for ext in ("png", "svg"):
    meta = {"Creator": "AstraRouter actual capture comparison"}
    if ext == "svg": meta["Date"] = None
    fig.savefig(OUT / f"csi-multi-frame.{ext}", dpi=200, facecolor=BG, metadata=meta)
plt.close(fig)
provenance = {"frames": n, "windows": windows, "continuousTimeSeries": False,
              "sourceFiles": input_hashes, "lastDeltaInputIndices": [previous, last]}
(OUT / "captures-provenance.json").write_text(json.dumps(provenance, indent=2)+"\n")

def inline_svg(path):
    s = path.read_text(); return s[s.index("<svg"):]
single = inline_svg(OUT / "csi-single-frame.svg")
multi = inline_svg(OUT / "csi-multi-frame.svg")
html = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AstraRouter · 实采 CSI</title>
<style>body{margin:0;background:#07101e;color:#e6f0ff;font:14px system-ui}main{max-width:1600px;margin:auto}nav{padding:20px 6%;display:flex;gap:12px;align-items:center;flex-wrap:wrap}button{background:#0c192b;color:inherit;border:1px solid #25384d;padding:10px 16px;border-radius:8px;cursor:pointer}button[aria-selected=true]{border-color:#44e8dc;color:#44e8dc}svg{width:100%;height:auto;display:block}nav span{color:#93a9c4;margin-left:auto}</style>
<main><nav><button data-tab="single" aria-selected="false">单帧：幅度 / 相位 / I-Q</button><button data-tab="multi" aria-selected="true">多帧：真实文件对照</button><span>独立窗口不拼成连续时间轴</span></nav>'''
# Prefix SVG ids to avoid collisions when both scientific figures share a page.
import re
for name, svg in (("single", single), ("multi", multi)):
    ids = set(re.findall(r'id="([^"]+)"', svg))
    for ident in sorted(ids, key=len, reverse=True):
        svg = svg.replace(f'id="{ident}"', f'id="{name}-{ident}"').replace(f'#{ident}"', f'#{name}-{ident}"').replace(f'#{ident})', f'#{name}-{ident})')
    html += f'<section id="{name}"'+(' hidden' if name=="single" else '')+'>'+svg+'</section>'
html += '''</main><script>document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('section').forEach(s=>s.hidden=s.id!==b.dataset.tab);document.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));});</script></html>'''
(OUT / "dashboard.html").write_text(html)
print(json.dumps(provenance, indent=2))
