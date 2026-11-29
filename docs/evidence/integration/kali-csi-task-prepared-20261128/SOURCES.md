# 源码身份核查（2026-11-28，基线构建轮）

## 结论

本轮 R2（厂商 iwlwifi 子树）与 R3（目标 headers）已由协调者转入并校验，成功构建无 CSI 厂商 iwlwifi 基线。运行内核 `6.1.99-rk3576-4` 的精确 commit 仍未证明（tag 是候选），但 headers + iwlwifi 子树 + 工具链的构建链路已实证可用。

## 已就位并校验的输入（SHA256 与 INPUTS-READY.md 一致）

| 输入 | 文件 | SHA256 | 状态 |
| --- | --- | --- | --- |
| 目标 headers | `inputs/linux-headers-6.1.99-rk3576-4.tar`（53,688,320 B） | `fe80172d2563f5b6cb6cf207ce2a266efcc78b79e87b56dd2a161fd8f2593868` | 解包后 `.config`/`Module.symvers` 哈希与板端一致 |
| 厂商 iwlwifi 子树 | `inputs/kernel-iwlwifi-1eb5e046...ffd.tar.gz`（973,987 B，186 文件 3,986,278 B） | `f40c9f95d0b7bd66cf74f37d61ec45a326010249fb80a2b6ebc6f656728ffea0` | 完整子树（含 manifest.json/upstream-tree.json 逐文件 Git blob SHA1） |
| IAX partial | `inputs/iax-partial-20d21a7.tar.gz`（212,277 B，23 文件） | `9426ef0a82359bd169d119134ade95938e64fafc9064ce05eb27cfec66b1ce52` | 仅研究材料，**非完整 IAX**，本轮未用于构建 |

## headers 关键事实（解包后复核）

- `.config` SHA256 = `2c5e9f5cc02fcdc8333b5875290ec706ea79254caaa8b94dddd08c41b83956cf`（= 板端）
- `Module.symvers` SHA256 = `a2345fd42030de0f024a6caa4ec2148ed211e5510ac7047200206b416594b78a`（= 板端）
- 关键配置：`CONFIG_CFG80211=y`、`CONFIG_MAC80211=y`、`CONFIG_IWLWIFI=m`、`CONFIG_IWLDVM=m`、`CONFIG_IWLMVM=m`、`CONFIG_IWLMEI` 未置位、`CONFIG_MODVERSIONS` 未置位、`CONFIG_DEBUG_FS=y`、`CONFIG_MODULE_UNLOAD=y`（vermagic 含 mod_unload）。
- `scripts/basic/fixdep`、`scripts/mod/modpost` 为 x86-64 ELF PIE（动态链接 ld-linux-x86-64.so.2），适合 Kali x86；产物为 aarch64，二者区分。
- `include/generated/autoconf.h`、`include/generated/uapi/linux/version.h`、`include/config/auto.conf`、`include/config/kernel.release`（=6.1.99-rk3576）均存在，构成可外部构建的 prepared 树。
- 目标 `Module.symvers` 15496 行，其中 `vmlinux` 14421（含内建 cfg80211/mac80211 导出）、`drivers/net/wireless/intel/iwlwifi/iwlwifi` 88（板端 iwlwifi 模块导出）。

## 厂商内核仓库（候选，非精确证明）

- `https://github.com/LubanCat/kernel`，分支 `lbc-develop-6.1`，源码 6.1.99。
- tag `linux-6.1.99-4` → annotated tag `1ac73be6053484d6d4e65fd7aff7bf5283f418a5` → commit `1eb5e0460564d8092d039e1ea817a7be35900ffd`（本次 iwlwifi 子树来源）。
- 三份核心头文件已与板端逐字节一致（见 reference/SOURCE-MATCH.md）。整内核 ABI 一致仍未证明（无 .buildinfo/.scmversion；CONFIG_MODVERSIONS 关闭、CRC 全 0）。

## 构建产物身份

- 产物：`iwlwifi.ko`（3,224,824 B）、`iwldvm.ko`（1,678,240 B）、`iwlmvm.ko`（3,527,568 B），均 ARM aarch64 REL、vermagic `6.1.99-rk3576 SMP mod_unload aarch64`。
- SHA256 与符号核对见 `artifacts/SHA256SUMS.txt`、`artifacts/undefined-symbols-check.txt`。
- 未加载；AP/CSI/FTM 运行未验证。

## 本机不匹配源（勿误用）

- 旧任务 `lubancat-build-env-20261127/build/kernel-6.1`（46 MiB 稀疏 DTS，HEAD `32112b00` 2026-11-17）——非 -4。
- `rk3566/sdk/kernel-6.1`（6.1.141，rk3566/rk3568 stan-rkr7）——其他项目 SDK，非 rk3576 6.1.99。

## 工具链

- `aarch64-none-linux-gnu-gcc` 10.3.1（arm-10.29 2021.07，ld 2.36.1），与板端编译器一致；容器只读挂 /opt/toolchain。
