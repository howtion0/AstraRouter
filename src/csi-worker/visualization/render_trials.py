#!/usr/bin/env python3
"""Draw all de-identified single-frame CSI samples from the board trial archive.

Each heatmap row is one independent driver load/window. There is no temporal
interpolation, frame filling, calibration or device attribution.
"""
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.patches import FancyBboxPatch

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
OUT = ROOT / "output"
SOURCE = DATA / "trial-samples.json"
data = json.loads(SOURCE.read_text())
samples = data["samples"]
outcomes = data["outcomes"]
assert data["schema"] == 1 and len(samples) == 18 and len(outcomes) == 26
assert Counter(s["group"] for s in samples) == {"NOHT": 11, "HT": 7}
assert {tuple(s["shape"]) for s in samples} == {(2, 1, 52), (2, 2, 56)}

# Every sample has 2 RX; only TX 0 is drawn in this overview.
amps = np.full((len(samples), 2, 56), np.nan, dtype=float)
for i, sample in enumerate(samples):
    for stream in sample["streams"]:
        if stream["tx"] != 0:
            continue
        values = np.asarray(stream["iq"], dtype=float)
        magnitude = np.hypot(values[:, 0], values[:, 1])
        amps[i, stream["rx"], :len(magnitude)] = magnitude
assert np.isfinite(amps[:, :, :52]).all()
assert np.isfinite(amps[:11, :, 52:]).sum() == 0
assert np.isfinite(amps[11:, :, 52:]).sum() == 7 * 2 * 4

font_path = Path("/System/Library/Fonts/STHeiti Medium.ttc")
if font_path.exists():
    font_manager.fontManager.addfont(str(font_path))
    family = font_manager.FontProperties(fname=str(font_path)).get_name()
else:
    family = "Noto Sans CJK SC"
plt.rcParams.update({
    "font.family": ["DejaVu Sans", family],
    "axes.unicode_minus": False,
    "svg.fonttype": "path",
    "svg.hashsalt": "AstraRouter-csi-trial-overview",
    "savefig.facecolor": "#07101e",
})

BG, PANEL, GRID = "#07101e", "#0c192b", "#25384d"
TEXT, MUTED = "#e6f0ff", "#93a9c4"
TEAL, ORANGE, RED, BLUE = "#44e8dc", "#ffae68", "#ff6b6b", "#4d6b8a"
cmap = LinearSegmentedColormap.from_list(
    "astra", ["#07101e", "#123a55", "#1f8a9a", "#44e8dc", "#fff0b2"])
cmap.set_bad(BG)

fig = plt.figure(figsize=(18, 12), facecolor=BG)
fig.text(.055, .952, "ASTRAROUTER   /   CSI TRIAL ARCHIVE", color=TEAL, size=11, weight="bold")
fig.text(.055, .902, "18 个真实单帧，26 次试验", color=TEXT, size=30, weight="bold")
fig.text(.055, .869, "每一行是一个独立驱动加载窗口  ·  不是时间序列", color=MUTED, size=12)
fig.text(.945, .952, "RK3576 · AX210", color=TEXT, size=12, ha="right", weight="bold")
fig.text(.945, .918, "2026-11-28 — 11-29", color=MUTED, size=10, ha="right")

# KPI cards.
cards = [
    ("26", "试验窗口", "18 个有样本", BLUE),
    ("18", "单帧样本", "11 NOHT + 7 HT", TEAL),
    ("1", "header / 窗口", "17 个有计数，均 1", ORANGE),
    ("0", "连续流", "未通过", RED),
]
for i, (big, label, small, color) in enumerate(cards):
    x = .055 + i * .225
    box = FancyBboxPatch((x, .775), .205, .070, transform=fig.transFigure,
                         boxstyle="round,pad=0.004,rounding_size=0.008",
                         facecolor=PANEL, edgecolor=GRID, linewidth=.7, zorder=-1)
    fig.patches.append(box)
    fig.text(x + .014, .812, big, color=color, size=21, weight="bold")
    fig.text(x + .014, .788, label + "  /  " + small, color=MUTED, size=8.2)

# Funnel: 26 windows -> 18 sampled -> 0 continuous.
ax_f = fig.add_axes([.055, .550, .400, .145], facecolor=PANEL)
ax_f.set_xlim(0, 29); ax_f.set_ylim(-1.15, 2.75); ax_f.axis("off")
ax_f.barh([2, 1, 0], [26, 18, .02], color=[BLUE, TEAL, RED], height=.44)
ax_f.text(26.5, 2, "26 窗口", color=TEXT, va="center", size=10, weight="bold")
ax_f.text(18.5, 1, "18 个单帧样本", color=TEXT, va="center", size=10, weight="bold")
ax_f.text(.6, 0, "0 连续采集", color=RED, va="center", size=10, weight="bold")
ax_f.text(0, -0.82,
          "8 个窗口无样本：init -110 ×1 / EBUSY ×1 / 无流量 ×2 / 中止 ×4",
          color=MUTED, size=7.6)
fig.text(.065, .704, "试验漏斗", color=TEXT, size=13, weight="bold")

# Counters: all recorded windows have exactly one header.
ax_c = fig.add_axes([.490, .550, .455, .145], facecolor=PANEL)
ax_c.axis("off")
fig.text(.500, .704, "计数只到一帧", color=TEXT, size=13, weight="bold")
counter_cells = [
    (.020, "17/17", "headers = 1", "GzEZrB 计数缺失", TEAL),
    (.360, "2 / 4", "chunks / 样本", "NOHT / HT", ORANGE),
    (.700, "0", "连续流", "未通过", RED),
]
for x, big, label, small, color in counter_cells:
    ax_c.text(x, .58, big, color=color, size=19, weight="bold")
    ax_c.text(x, .28, label, color=TEXT, size=9)
    ax_c.text(x, .10, small, color=MUTED, size=7.6)

# Sample gallery: rows are windows, columns are raw tone storage positions.
vmax = float(np.nanpercentile(amps, 99))
vmax = vmax if vmax > 0 else 1.0
labels = [s["label"] for s in samples]
for rx, left, title in ((0, .160, "RX 0  ·  TX 0"), (1, .545, "RX 1  ·  TX 0")):
    ax = fig.add_axes([left, .115, .335, .405], facecolor=BG)
    image = ax.imshow(np.ma.masked_invalid(amps[:, rx, :]), origin="upper",
                      aspect="auto", interpolation="nearest", cmap=cmap,
                      vmin=0, vmax=vmax)
    ax.set_xticks([0, 8, 16, 24, 32, 40, 48, 55])
    ax.tick_params(axis="x", colors=MUTED, labelsize=7.5, length=0, pad=5)
    ax.set_xlabel("tone index（存储顺序）", color=MUTED, size=8, labelpad=5)
    ax.set_yticks(range(len(samples)))
    ax.set_yticklabels(labels, fontsize=7.4)
    for tick, sample in zip(ax.get_yticklabels(), samples):
        tick.set_color(TEAL if sample["group"] == "NOHT" else ORANGE)
    if rx == 1:
        ax.set_yticklabels([])
    ax.tick_params(axis="y", length=0, pad=4)
    for spine in ax.spines.values():
        spine.set_color(GRID)
    ax.axhline(10.5, color=TEXT, linewidth=1.2, linestyle=(0, (3, 3)), alpha=.75)
    ax.set_title(title, color=TEXT, size=13, loc="left", pad=10, weight="bold")

cax = fig.add_axes([.900, .115, .012, .405])
cb = fig.colorbar(image, cax=cax)
cb.ax.tick_params(colors=MUTED, labelsize=7.5)
cb.outline.set_edgecolor(GRID)
cb.set_label("raw |H|", color=MUTED, size=8)

fig.text(.075, .396, "NOHT", color=TEAL, size=8, rotation=90, va="center")
fig.text(.075, .194, "HT", color=ORANGE, size=8, rotation=90, va="center")
fig.text(.160, .055, "无插值、无补帧、无跨窗口时间轴；HT 样本的 TX1 未在总览中展开。",
         color=MUTED, size=8.5)
fig.text(.160, .032, "NOHT 与 HT 的 tone 映射不同；横轴为存储序号，不做重采样。NOHT 后 4 列为空位，不是补零。",
         color=MUTED, size=8.5)
fig.text(.160, .010, "原始样本在私有归档；此处只使用去标识矩阵 · 未校准 · 不推断距离/活动/身份",
         color=MUTED, size=8)

OUT.mkdir(exist_ok=True)
for ext in ("png", "svg"):
    meta = {"Creator": "AstraRouter CSI trial overview"}
    if ext == "svg":
        meta["Date"] = None
    fig.savefig(OUT / f"csi-trial-overview.{ext}", dpi=200, facecolor=BG, metadata=meta)
plt.close(fig)

# Keep generated SVG free of trailing whitespace so git diff --check stays clean.
svg_path = OUT / "csi-trial-overview.svg"
svg_path.write_text("\n".join(line.rstrip() for line in svg_path.read_text().splitlines()) + "\n")

outputs = {}
for ext in ("png", "svg"):
    path = OUT / f"csi-trial-overview.{ext}"
    outputs[ext] = {"bytes": path.stat().st_size, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
provenance = {
    "figure": "csi-trial-overview",
    "samples": len(samples),
    "groups": dict(Counter(s["group"] for s in samples)),
    "outcomes": dict(Counter(o["outcome"] for o in outcomes)),
    "continuousTimeSeries": False,
    "input": {"trial-samples.json": hashlib.sha256(SOURCE.read_bytes()).hexdigest()},
    "rawSamples": [{"trial": s["trial"], "rawSha256": s["rawSha256"]} for s in samples],
    "outputs": outputs,
    "limitations": data["limitations"],
}
(OUT / "trial-overview-provenance.json").write_text(json.dumps(provenance, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({"samples": len(samples), "groups": provenance["groups"], "outputs": outputs}, indent=2))
