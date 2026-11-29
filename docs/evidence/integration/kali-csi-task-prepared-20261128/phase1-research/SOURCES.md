# 源码身份核查（2026-11-28）

## 结论

`inputs/` 为空，运行内核 `6.1.99-rk3576-4` 的匹配厂商源码、目标 headers、IAX 源码均未在本机就位。本机存在的两份内核树均**不匹配**运行内核，不能作为基线。

## 本机已存在但“不匹配”的内核树

### 1. 旧任务稀疏 DTS 树（不可用）
- 路径：`/home/howtion/tasks/lubancat-build-env-20261127/build/kernel-6.1`
- 大小 46 MiB，HEAD `32112b00d20a7b72b59ad21b068c1541da6fc0d2`，提交时间 2026-11-17。
- 晚于板端 2025-08 构建，且为 DTS-only 稀疏检出（无 drivers/net/wireless），**不是** -4 精确源码。按任务要求不得在此树 git fetch/sparse 修改。

### 2. rk3566 SDK 内核（其他项目，只读，不可用）
- 路径：`/home/howtion/rk3566/sdk/kernel-6.1`（2.9 GiB，`.repo` 管理，另一项目 SDK）。
- Makefile：VERSION=6 / PATCHLEVEL=1 / SUBLEVEL=141 / EXTRAVERSION=，即 **6.1.141**。
- `git describe` = `linux-6.1-stan-rkr7-4-g1e5deed8940d`，分支 `linux-6.1-stan-rkr7`（rk3566/rk3568 泰山派），非 rk3576、非 6.1.99。
- 该树 iwlwifi 存在但 `.config` 未启用 `CONFIG_IWLWIFI`。**不能**当匹配源；未修改。

## 运行内核匹配的候选来源（尚待 Mac 转入）

### 厂商内核仓库
- 仓库：`https://github.com/LubanCat/kernel`，分支 `lbc-develop-6.1`，源码版本 6.1.99。
- 官方 tag `linux-6.1.99-4` → annotated tag object `1ac73be6053484d6d4e65fd7aff7bf5283f418a5` → 指向 commit `1eb5e0460564d8092d039e1ea817a7be35900ffd`（2025-07-21，仅 `.version` 3→4）。
- 该 commit 是**候选**，不是运行内核源码的精确证明（无 .buildinfo/.scmversion 来源映射；GitHub unsigned）。
- 已由板端只读核实三份核心头文件与该 tag commit 逐字节一致：
  - `include/net/cfg80211.h` = `6c5ed4a877cd046cc7bddf02a726cfa52887aa78d42df07b6691be4c2a415423`
  - `include/net/mac80211.h` = `79c4674c3e49af3da7d2280dc247d14771e12dc8c68e0bc41a4bd9dbed8f1ca4`
  - `include/uapi/linux/nl80211.h` = `0d46b06a6f612cdb769bbcf45bbbfeffc0bec83994d2bab75b16de9b8a1aa624`

### 板端 headers 关键哈希（已只读核实，待协调者把工作副本放入 inputs）
- `.config` SHA256 = `2c5e9f5cc02fcdc8333b5875290ec706ea79254caaa8b94dddd08c41b83956cf`
- `Module.symvers` SHA256 = `a2345fd42030de0f024a6caa4ec2148ed211e5510ac7047200206b416594b78a`
- `CONFIG_MODVERSIONS` 未启用，导出 CRC 全 0，不能靠 CRC 证明 ABI。
- headers 内 `scripts/basic/fixdep`、`scripts/mod/modpost` 为 x86-64 ELF，适合在 Kali x86 使用。

### IAX 固定源码（尚待 Mac 转入）
- commit `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`，tree 实测 1236 blob、39,949,899 bytes（≈38.1 MiB）。
- 完整下载/校验由 Mac 完成；SHA256 由 Mac 计算（非厂商签名）。
- 本机任何位置均未发现 IAX/iaxcsi/vendor-cmd.c 源码。

## 工具链身份
- 见 ENVIRONMENT.md：gcc 10.3.1（arm-10.29 2021.07），与板端编译器记录一致，无需再请求。
