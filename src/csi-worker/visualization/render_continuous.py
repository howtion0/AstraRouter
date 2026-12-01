#!/usr/bin/env python3
"""Render same-load continuous CSI time-series heatmaps and 2x2 root-cause attribution.

Every row in the left pair is a consecutive sample from one single AP-coexistence
driver load (apfw71ps1-20261201, 64 samples, 2x1x52 NOHT20). Every row in the
right pair is a consecutive sample from one single HT20 monitor driver load
(fw71ps1b-20261201, 48 samples, 2x2x56 HT20, TX0 shown). Y-axes are exact capture
sequence indices (no wall-clock interpolation, no padding, no per-row scaling).
"""
import hashlib
import json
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
SOURCE = DATA / "continuous-fw71.json"

payload = json.loads(SOURCE.read_text())
assert payload["schema"] == 1
ap_series = payload["series"]["apfw71ps1"]
ht_series = payload["series"]["fw71ps1b"]
iso_ps2 = payload["series"]["iso_fw71ps2"]
iso_fw72 = payload["series"]["iso_fw72ps1"]

assert len(ap_series["samples"]) == 64 and ap_series["shape"] == [2, 1, 52]
assert len(ht_series["samples"]) == 48 and ht_series["shape"] == [2, 2, 56]
assert len(iso_ps2["samples"]) == 16 and iso_ps2["shape"] == [2, 1, 52]
assert len(iso_fw72["samples"]) == 1 and iso_fw72["shape"] == [2, 1, 52]

all_hashes = [
    s["rawSha256"]
    for group in (ap_series, ht_series, iso_ps2, iso_fw72)
    for s in group["samples"]
]
assert len(all_hashes) == 129 and len(set(all_hashes)) == 129


def extract_tx0_amp(series_obj, n_tones):
    frames = series_obj["samples"]
    arr = np.zeros((len(frames), 2, n_tones), dtype=float)
    for idx, frame in enumerate(frames):
        for stream in frame["streams"]:
            if stream["tx"] != 0:
                continue
            iq = np.asarray(stream["iq"], dtype=float)
            assert iq.shape == (n_tones, 2)
            arr[idx, stream["rx"], :] = np.hypot(iq[:, 0], iq[:, 1])
    assert np.isfinite(arr).all() and (arr > 0).any()
    return arr


ap_amp = extract_tx0_amp(ap_series, 52)
ht_amp = extract_tx0_amp(ht_series, 56)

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
    "svg.hashsalt": "AstraRouter-csi-continuous-fw71",
    "savefig.facecolor": "#07101e",
})

BG, PANEL, GRID = "#07101e", "#0c192b", "#25384d"
TEXT, MUTED = "#e6f0ff", "#93a9c4"
TEAL, ORANGE, RED, BLUE = "#44e8dc", "#ffae68", "#ff6b6b", "#5c85ad"
cmap = LinearSegmentedColormap.from_list(
    "astra", ["#07101e", "#123a55", "#1f8a9a", "#44e8dc", "#fff0b2"]
)

fig = plt.figure(figsize=(18, 12.4), facecolor=BG)
fig.text(.055, .955, "ASTRAROUTER   /   CONTINUOUS CSI & 2×2 ROOT-CAUSE ATTRIBUTION",
         color=TEAL, size=11, weight="bold")
fig.text(.055, .906, "同一次驱动加载连续 CSI：AP 共存 64 帧 + HT20 48 帧",
         color=TEXT, size=27, weight="bold")
fig.text(.055, .874,
         "单变量 2×2 对照定位：API 72 固件首帧后锁死（headers=1）  ·  官方 API 71 固件（71.058653f6.0）恢复连续流",
         color=MUTED, size=11.2)
fig.text(.945, .955, "RK3576 · AX210", color=TEXT, size=12, ha="right", weight="bold")
fig.text(.945, .922, "2026-12-01 实机采集", color=MUTED, size=10, ha="right")

cards = [
    ("64 帧", "AP 共存单次加载", "打满采集器单轮上限（2×1×52）", TEAL),
    ("48 帧", "HT20 单次加载", "10.2s 窗口连续（2×2×56）", ORANGE),
    ("1 vs 16", "2×2 归因对照", "fw72+ps1=1 帧 vs fw71+ps2=16 帧", TEAL),
    ("0", "重组异常 / 丢弃", "invalid=0 · expired=0 · rx_queues=9", BLUE),
]
for i, (big, label, small, color) in enumerate(cards):
    x = .055 + i * .225
    box = FancyBboxPatch((x, .782), .205, .068, transform=fig.transFigure,
                         boxstyle="round,pad=0.004,rounding_size=0.008",
                         facecolor=PANEL, edgecolor=GRID, linewidth=.7, zorder=-1)
    fig.patches.append(box)
    fig.text(x + .013, .819, big, color=color, size=20, weight="bold")
    fig.text(x + .013, .793, f"{label}  ·  {small}", color=MUTED, size=7.8)

# Left middle: 2x2 attribution bar chart.
ax_b = fig.add_axes([.055, .555, .455, .165], facecolor=PANEL)
ax_b.set_xlim(0, 76)
ax_b.set_ylim(-0.6, 4.6)
ax_b.axis("off")
fig.text(.065, .730, "单变量 2×2 归因对照（单次加载内 headers 实测值）",
         color=TEXT, size=12.5, weight="bold")
bars = [
    (4, 1.0, RED, "fw72 + ps=2（前序 26 轮）", "1 帧后锁死"),
    (3, 1.0, RED, "fw72 + ps=1（iso 对照 A · AP 8s）", "1 帧后锁死"),
    (2, 16.0, TEAL, "fw71 + ps=2（iso 对照 B · AP 8s）", "16 帧连续"),
    (1, 48.0, ORANGE, "fw71 + ps=1（Monitor HT20 · 10.2s）", "48 帧连续"),
    (0, 64.0, TEAL, "fw71 + ps=1（AP 共存 · 15s）", "64 帧（满上限）"),
]
for y, val, col, left_lbl, right_lbl in bars:
    ax_b.barh(y, max(val, 1.2) * 0.52 + 28, left=0, height=0, alpha=0)
    ax_b.text(0.8, y, left_lbl, color=TEXT, va="center", size=8.6)
    bar_x0 = 33.0
    w = max(val * 0.45, 0.9)
    ax_b.barh(y, w, left=bar_x0, color=col, height=0.46)
    ax_b.text(bar_x0 + w + 1.0, y, right_lbl, color=col, va="center", size=8.8, weight="bold")

# Right middle: driver & decoder verification summary.
ax_m = fig.add_axes([.535, .555, .410, .165], facecolor=PANEL)
ax_m.axis("off")
fig.text(.545, .730, "驱动入口分发与独立解码一致性", color=TEXT, size=12.5, weight="bold")
metrics = [
    (.03, .58, "128 / 128", "fw71 连续帧唯一 SHA256", "AP 64 + HT20 48 + AP(ps2) 16", TEAL),
    (.37, .58, "240 / 240", "HT20 入队 = 分发", "48 header + 192 chunk · purged=0", ORANGE),
    (.71, .58, "48 / 48", "iso fw71+ps2 入队 = 分发", "16 header + 32 chunk · invalid=0", TEAL),
]
for mx, my, big, l1, l2, col in metrics:
    ax_m.text(mx, my, big, color=col, size=17.5, weight="bold")
    ax_m.text(mx, .30, l1, color=TEXT, size=8.6)
    ax_m.text(mx, .11, l2, color=MUTED, size=7.4)

# Shared color scale across all 4 continuous heatmaps.
vmax = float(np.percentile(np.concatenate([ap_amp.ravel(), ht_amp.ravel()]), 99))
vmax = vmax if vmax > 0 else 1.0

fig.text(.075, .505, "A. 同加载 AP 热点共存连续流（apfw71ps1 · 64 帧 · NOHT20 2×1×52）",
         color=TEAL, size=11.8, weight="bold")
fig.text(.515, .505, "B. 同加载 HT20 监听连续流（fw71ps1b · 48 帧 · MIMO2 2×2×56，展示 TX0）",
         color=ORANGE, size=11.8, weight="bold")

panels = [
    (ap_amp[:, 0, :], .075, "AP 共存  ·  RX 0 · TX 0", 52, [0, 12, 25, 38, 51], [0, 15, 31, 47, 63], True),
    (ap_amp[:, 1, :], .275, "AP 共存  ·  RX 1 · TX 0", 52, [0, 12, 25, 38, 51], [0, 15, 31, 47, 63], False),
    (ht_amp[:, 0, :], .515, "HT20 连续  ·  RX 0 · TX 0", 56, [0, 13, 27, 41, 55], [0, 11, 23, 35, 47], True),
    (ht_amp[:, 1, :], .715, "HT20 连续  ·  RX 1 · TX 0", 56, [0, 13, 27, 41, 55], [0, 11, 23, 35, 47], False),
]

last_img = None
for mat, left, title, n_tones, xticks, yticks, show_ylabel in panels:
    ax = fig.add_axes([left, .095, .182, .375], facecolor=BG)
    last_img = ax.imshow(mat, origin="upper", aspect="auto", interpolation="nearest",
                         cmap=cmap, vmin=0, vmax=vmax)
    ax.set_xticks(xticks)
    ax.tick_params(axis="x", colors=MUTED, labelsize=7.5, length=0, pad=4)
    ax.set_xlabel(f"tone index (0..{n_tones - 1})", color=MUTED, size=8, labelpad=4)
    ax.set_yticks(yticks)
    if show_ylabel:
        ax.set_yticklabels([f"#{y + 1}" for y in yticks], fontsize=7.5, color=MUTED)
        ax.set_ylabel("同次加载内采集序号", color=MUTED, size=8.5, labelpad=4)
    else:
        ax.set_yticklabels([])
    ax.tick_params(axis="y", length=0, pad=3)
    for spine in ax.spines.values():
        spine.set_color(GRID)
    ax.set_title(title, color=TEXT, size=10.5, loc="left", pad=7, weight="bold")

cax = fig.add_axes([.915, .095, .012, .375])
cb = fig.colorbar(last_img, cax=cax)
cb.ax.tick_params(colors=MUTED, labelsize=7.5)
cb.outline.set_edgecolor(GRID)
cb.set_label("raw |H|", color=MUTED, size=8)

fig.text(.075, .042,
         "左二图：AstraRouter-Test AP 在线关联客户端期间单次加载连续采集的 64 帧（NOHT20，52 tone）；右二图：单次加载 10.2s 连续采集的 48 帧（HT20，56 tone，TX0）。",
         color=MUTED, size=8.3)
fig.text(.075, .022,
         "纵轴为真实接收保存序号，无插值、无补帧、无逐帧归一化；原厂 iwlwifi.ko（rx_queues=9）未改动，仅通过临时 firmware_class.path 加载官方 71.058653f6.0 固件，测后已回滚。",
         color=MUTED, size=8.3)
fig.text(.075, .005,
         "原始 .csiraw 保留于本机 0700 私有缓存；仓库仅存去标识 I/Q 矩阵与 SHA256 · 未做相位/幅度校准，不直接宣称长期吞吐或运动分类精度",
         color=MUTED, size=7.8)

OUT.mkdir(exist_ok=True)
for ext in ("png", "svg"):
    meta = {"Creator": "AstraRouter continuous CSI fw71"}
    if ext == "svg":
        meta["Date"] = None
    fig.savefig(OUT / f"csi-continuous-fw71.{ext}", dpi=200, facecolor=BG, metadata=meta)
plt.close(fig)

svg_path = OUT / "csi-continuous-fw71.svg"
svg_path.write_text("\n".join(line.rstrip() for line in svg_path.read_text().splitlines()) + "\n")

outputs = {}
for ext in ("png", "svg"):
    p = OUT / f"csi-continuous-fw71.{ext}"
    outputs[ext] = {"bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}

provenance = {
    "figure": "csi-continuous-fw71",
    "continuousTimeSeries": True,
    "firmwareFixed": "iwlwifi-ty-a0-gf-a0-71.ucode (71.058653f6.0, release/core68::058653f6)",
    "seriesCounts": {
        "apfw71ps1": len(ap_series["samples"]),
        "fw71ps1b": len(ht_series["samples"]),
        "iso_fw71ps2": len(iso_ps2["samples"]),
        "iso_fw72ps1": len(iso_fw72["samples"]),
    },
    "input": {"continuous-fw71.json": hashlib.sha256(SOURCE.read_bytes()).hexdigest()},
    "outputs": outputs,
    "limitations": payload["limitations"],
}
(OUT / "continuous-fw71-provenance.json").write_text(json.dumps(provenance, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({"seriesCounts": provenance["seriesCounts"], "outputs": outputs}, indent=2))
