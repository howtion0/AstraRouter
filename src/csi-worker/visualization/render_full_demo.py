#!/usr/bin/env python3
"""Render anonymized AX210 amplitude frames from the live integration trial."""
import argparse
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('frames', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    frames = json.loads(args.frames.read_text())
    amplitudes = np.asarray([frame['amplitudes'] for frame in frames], dtype=float)
    if len(frames) < 2 or any(frame['shape'] != [2, 1, 52] for frame in frames):
        raise ValueError('Expected at least two 2×1×52 CSI frames')
    amplitudes = amplitudes.reshape(len(frames), 2, 52)
    if not np.isfinite(amplitudes).all() or np.any(amplitudes <= 0):
        raise ValueError('Expected finite positive amplitudes')
    elapsed = np.asarray([frame['elapsed'] for frame in frames], dtype=float)
    elapsed -= elapsed[0]
    if np.any(np.diff(elapsed) < 0):
        raise ValueError('Frames must be time ordered')
    relative_db = 20 * np.log10(amplitudes / np.median(amplitudes, axis=0))
    change = np.median(np.abs(np.diff(relative_db, axis=0)), axis=(1, 2))
    limit = max(0.25, np.quantile(np.abs(relative_db), .99))

    plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 10,
                         'text.color': '#e8eef6', 'axes.labelcolor': '#afc0d0',
                         'xtick.color': '#afc0d0', 'ytick.color': '#afc0d0',
                         'axes.edgecolor': '#314257'})
    fig = plt.figure(figsize=(13, 8), facecolor='#101925')
    fig.text(.075, .945, 'ASTRAROUTER  /  LIVE RF TELEMETRY', color='#6edcc4', fontsize=12, weight='bold')
    fig.text(.075, .895, 'Wi-Fi CSI · Real AX210 capture', fontsize=26, weight='bold')
    fig.text(.075, .852, f'{len(frames):,} frames  ·  {elapsed[-1]:.2f} seconds  ·  2 receive antennas × 52 subcarriers', fontsize=13, color='#b5c9da')
    grid = fig.add_gridspec(3, 2, left=.075, right=.935, top=.79, bottom=.13,
                            width_ratios=[1, .022], height_ratios=[1, 1, .85], hspace=.52, wspace=.045)
    for antenna in range(2):
        ax = fig.add_subplot(grid[antenna, 0])
        im = ax.imshow(relative_db[:, antenna, :].T, origin='lower', aspect='auto',
                       cmap='RdBu_r', vmin=-limit, vmax=limit, interpolation='nearest')
        ax.set_title(f'RX {antenna + 1}  /  Amplitude relative to per-subcarrier median', loc='left', fontsize=11, pad=8)
        ax.set_ylabel('Subcarrier')
        ax.set_xlabel('Frame index')
        ax.set_yticks([0, 25, 51], [1, 26, 52])
    cbar = fig.colorbar(im, cax=fig.add_subplot(grid[:2, 1]))
    cbar.set_label('Relative amplitude (dB)')
    ax = fig.add_subplot(grid[2, 0])
    ax.set_facecolor('#152333')
    ax.scatter(elapsed[1:], change, s=4, alpha=.67, color='#6edcc4', linewidth=0)
    ax.set_title('Adjacent-frame channel variation', loc='left', fontsize=11, pad=8)
    ax.set_xlabel('Capture time (s)')
    ax.set_ylabel('Median |Δ| (dB)')
    ax.grid(alpha=.17, color='#a3b8cf')
    ax.set_xlim(0, elapsed[-1])
    ax.set_ylim(bottom=0)
    fig.text(.075, .045, 'Measured RF variation · AP mode with an associated Android client · Frame spacing is irregular', fontsize=10, color='#9aafc2')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.output, dpi=150, facecolor=fig.get_facecolor())
    plt.close(fig)


if __name__ == '__main__':
    main()
