# CSI 模块产物说明

这两个 `.ko` 是 2026-11-29 板端受控试验用的候选构建，不是可部署发布包。它们只匹配 `6.1.99-rk3576`、`CONFIG_CFG80211=y`/`CONFIG_MAC80211=y` 的目标内核；换内核或板型不要加载。

| 文件 | SHA256 | 说明 |
| --- | --- | --- |
| `iwlwifi.ko` | `83820b57f8c5d0eba7f9f69fa65cbe28706913046bf85a0502827758e330ee00` | 候选 core；包含 `disable_msix` 诊断参数，来自 [msi-core-diff.patch](../evidence/msi-core-diff.patch) |
| `iwlmvm.ko` | `68d0a530d50d8cc371a0c77e764ad28b25add2488dbcb2d0ade695248a22b4bb` | 候选 MVM；包含 CSI 数据路径、重组和诊断计数 |

`SHA256SUMS` 是本目录两个文件的校验值。校验通过只证明文件一致，不证明加载、连续 CSI、AP 共存、ABI 或稳定性通过。

## 与 `source/` 的差异

`source/` 是可复现的 CSI 候选源码，但**不含** `disable_msix` 诊断改动；该改动只在 `iwlwifi.ko` 产物和 `evidence/msi-core-diff.patch` 里。因此：

- 直接按 `scripts/build.sh` 构建 `source/`，得到的是普通候选 core（板端历史哈希 `656981d6624d1a34…`，大小 3,230,328 B），不是本目录的 `iwlwifi.ko`。
- 要复现本目录的 `iwlwifi.ko`，先应用 `evidence/msi-core-diff.patch` 再构建。
- 本目录的 `iwlmvm.ko` 与 `source/` 的候选 MVM 对应，但具体编译时间/工具链影响字节，未承诺逐字节复现。

## 历史试验产物

2026-11-28–29 的 26 个板端试验目录里共有 11 个不同的 core/MVM 构建（包括普通 core、rxdiag、HT20、AMSDU、旧固件、MSI 等变体）。仓库只保留最终这一对 `.ko` 和 `source/`；其余构建及原始样本在 Mac 私有缓存 `~/Library/Caches/AstraRouter/board-20261129/`，不进入 Git。试验日志和已排除项在 `evidence/` 与 [CSI 证据索引](../../../../../docs/evidence/csi-review/README.md)。

## 加载边界

不要直接 `insmod` 或替换 `/lib/modules`。任何加载都应使用显式维护窗口、保留原厂模块/固件哈希、自动回滚和有线上网通道；先读 `scripts/trial-*.sh` 和 `docs/evidence/csi-review/CONTINUITY-STATUS.md`。
