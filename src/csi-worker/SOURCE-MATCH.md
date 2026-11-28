# CSI 源码输入与运行内核匹配

核查日期：2026-11-28。当前结论：找到官方 `linux-6.1.99-4` 标签与三份无线核心头文件的逐字节匹配证据，但**运行内核对应的精确 commit 仍未证明**。不把最新分支 SHA 或版本号相同当作二进制源码匹配。

## 板端包与构建证据

| 项目 | 实测 |
| --- | --- |
| image 包 | `linux-image-6.1.99-rk3576` / `6.1.99-rk3576-4`，hold |
| headers 包 | `linux-headers-6.1.99-rk3576` / 同版本，hold |
| 包 Source 字段 | `linux-upstream`，未给 commit |
| changelog | 仅 Custom built Linux kernel；2025-08-12 16:45 +0800 |
| 运行 `/proc/version` | `6.1.99-rk3576 #4 SMP Wed Aug 13 11:04:35 CST 2025` |
| headers `utsversion.h` | `#4 SMP Tue Aug 12 16:47:48 CST 2025` |
| 编译器 | ARM GNU 10.3-2021.07 / GCC 10.3.1 / binutils 2.36.1 |
| 当前 APT 候选 | `6.1.99-rk3576-7`，不是安装版本 |

时间不同不能单独证明 ABI 错误，但也不能视为运行内核与 headers 必然完全一致。包 copyright 是通用 kernel.org 说明，没记录厂商 commit；已检查的安装文档/headers 元数据未提供 `.buildinfo` 或 `.scmversion` 来源映射。没有升级包、改内核或编译。

原始记录：[kernel-package-metadata.log](evidence/kernel-package-metadata.log)。

## 官方 tag 与候选关系

- 仓库：[LubanCat/kernel](https://github.com/LubanCat/kernel)。
- [tag `linux-6.1.99-4`](https://github.com/LubanCat/kernel/tree/linux-6.1.99-4) 的 annotated tag object：`1ac73be6053484d6d4e65fd7aff7bf5283f418a5`，2025-07-21。
- 指向 commit：[`1eb5e0460564d8092d039e1ea817a7be35900ffd`](https://github.com/LubanCat/kernel/commit/1eb5e0460564d8092d039e1ea817a7be35900ffd)，2025-07-21；提交只将 `.version` 从 3 改成 4。GitHub verification 为 unsigned，没有把此来源当作签名验证。
- API 未找到对应 GitHub Release 对象（404）；tag 存在不等于附有可验证的 Debian buildinfo。
- 按运行内核构建日期查询官方 `lbc-develop-6.1`，当时可见的最新候选是 `4c20061aff6918483658eafc787424ff35754f81`（2025-08-12）；比 tag 多 56 commits。这是时间筛选候选，不是确认的构建来源。
- compare API 文件列表最多返回 300 项，不能以未出现在列表中证明某目录没有改变。额外独立查询两 commit 的 `drivers/net/wireless/intel/iwlwifi` 目录，**Git tree object 完全相同**：`5320192d343f9f9f018e192275fbb2cb93e3618f`。所以这两个候选之间 iwlwifi 子树内容一致，但尚不能证明运行二进制没有未提交修改。详见 [kernel-candidate-compare.json](evidence/kernel-candidate-compare.json)。

## 三份核心头文件一致

从官方 tag 固定 commit 用 HTTPS 读取，与板端对应 headers 计算 SHA256，三项一致：

| 路径 | SHA256 |
| --- | --- |
| `include/net/cfg80211.h` | `6c5ed4a877cd046cc7bddf02a726cfa52887aa78d42df07b6691be4c2a415423` |
| `include/net/mac80211.h` | `79c4674c3e49af3da7d2280dc247d14771e12dc8c68e0bc41a4bd9dbed8f1ca4` |
| `include/uapi/linux/nl80211.h` | `0d46b06a6f612cdb769bbcf45bbbfeffc0bec83994d2bab75b16de9b8a1aa624` |

这证明这三个输入一致，支持开展基线构建研究；不能推广成整内核配置/源代码/ABI 一致。

板端 `.config` SHA256：`2c5e9f5cc02fcdc8333b5875290ec706ea79254caaa8b94dddd08c41b83956cf`。

板端 `Module.symvers` SHA256：`a2345fd42030de0f024a6caa4ec2148ed211e5510ac7047200206b416594b78a`。`CONFIG_MODVERSIONS` 未启用，导出 CRC 为零，不能靠 CRC 证明二进制 ABI。

板 `/boot/Image-6.1.99-rk3576` SHA256：`f3d0ce22b9217e3f56bd6e1bec4804126d5ac173efb1dbf159f7b3017a7e6e7f`，仅为自算现存文件哈希。

## 旧缓存及最小 Kbuild 输入

Kali 已有 `/home/howtion/tasks/lubancat-build-env-20261127/build/kernel-6.1`，46 MiB 稀疏树，HEAD `32112b00d20a7b72b59ad21b068c1541da6fc0d2`。官方提交时间为 **2026-11-17**，晚于板端 2025 年构建。它是此前 DTS 验证来源，**不匹配本次 -4 精确源码要求**，不能沿用成确认基线。保留原缓存，不覆盖其他任务。

最小后续输入方案：Mac 从候选 tag 固定 commit 获取 `drivers/net/wireless/intel/iwlwifi/` 子树，配合板端 headers 的完整工作副本（含 include、arch/arm64/include、scripts、generated 配置、Makefile、Module.symvers），在独立 Kali 目录研究外部 Kbuild。不可仅拿几个 `.c` 文件声明可编译。

板上 headers 中 `scripts/basic/fixdep`、`scripts/mod/modpost` 实际为 **x86-64 ELF**，适用于在 Kali x86 主机进一步检查动态库后使用，不能根据包 Architecture=arm64 就认为这两个工具为 ARM64。现有 ARM 官方 10.3.1 交叉工具链缓存可复用；构建命令模板和资源限制见 [PORTING.md](PORTING.md)。若目标目录 Kbuild 依赖未被导出的厂商专用头文件，补取固定 SHA 的必要文件；不以下载完整 SDK 作为默认解法。

## IAX 下载及部分源码

固定 commit：`20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`。完整 tree 1236 个 blob、39,949,899 bytes。尚无完整、已校验压缩包。

Mac 直连和现有本机代理各一次完整请求均在 60 秒超时；一次 Range 续传返回“不支持 byte ranges”。不继续自动重试。两个残包仅存 Mac `/tmp/astra-csi-research/`，不可解包/构建/传作完整输入。每个残包的实际大小、SHA256 与失败状态见 [iax-download-status.json](evidence/iax-download-status.json)，这些不是官方完整包校验值。

已读到的固定 SHA **23 个文件、908,804 bytes**关键源码另存 **Mac 独立持久缓存** `/Users/howtion/Library/Caches/AstraRouter/sources/iax-20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/`，逐文件 URL/大小/SHA256 见 [iax-partial-source-manifest.json](evidence/iax-partial-source-manifest.json)。这是移植研究材料，不是完整可构建源码；第三方代码没有加入 AstraRouter 普通 Git。

## 厂商最小 iwlwifi 基线已备齐

更新：Mac 以 4 并发、单请求 15 秒、全局 300 秒上限运行了一轮下载，耗时 201.8 秒，无重试、无失败。固定 commit `1eb5e0460564d8092d039e1ea817a7be35900ffd` 的 `drivers/net/wireless/intel/iwlwifi/` **186/186 文件，3,986,278 bytes 已完整获取**。

每个源文件都同时核对 upstream Git tree 的预期大小、Git blob SHA1，并自算 SHA256；最终打包前再次验证。清单见 [kernel-iwlwifi-source-manifest.json](evidence/kernel-iwlwifi-source-manifest.json)。

- Mac 独立缓存：`/Users/howtion/Library/Caches/AstraRouter/sources/kernel-iwlwifi-1eb5e0460564d8092d039e1ea817a7be35900ffd/`
- 包：同级 `kernel-iwlwifi-1eb5e0460564d8092d039e1ea817a7be35900ffd.tar.gz`
- 压缩包大小：973,987 bytes
- 压缩包自算 SHA256：`f40c9f95d0b7bd66cf74f37d61ec45a326010249fb80a2b6ebc6f656728ffea0`
- 包内为未修改源码子树、manifest.json、upstream-tree.json，无模型权重或认证数据。包哈希用于传输一致性，非厂商签名。

这份输入是**完整 iwlwifi 子树，不是完整内核，更不是已成功构建或加载的模块**。已通知 Kali Pi 协调 agent 可复制为基线输入；是否传到远端以其交付记录为准。尚未安装或编译。后续外部 Kbuild 仍需 headers 的完整工作副本和现有工具链，缺失依赖按 Pi 构建日志补取，不拉完整 SDK。
