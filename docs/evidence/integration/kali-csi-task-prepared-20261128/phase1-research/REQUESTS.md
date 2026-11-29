# 所需输入（协调者 Mac 下载后转入 inputs/）

本机仅有 DeepSeek API 出口，无法下载任何源码/headers/依赖；且任务禁止本任务直接大文件下载（含 git 隐式 promisor 下载）。以下为第一阶段必需输入。文件未齐则不开始构建。

## R1. IAX 源码树（固定 commit）——评审与补丁来源

- Git tree：`https://github.com/fflq/iax/tree/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 下载 URL（tar.gz）：`https://codeload.github.com/fflq/iax/tar.gz/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 固定 commit：`20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 大小：39,949,899 bytes（≈38.1 MiB），tree 1236 个 blob（实测）。
- SHA256：**由 Mac 下载完成后计算**（压缩包哈希非厂商发布签名）。
- 用途：评审 AP CSI 数据路径（iwlwifi/mvm 相关文件）、生成独立补丁。解包放 `inputs/iax/`。
- 注意：此前两次 60s 请求均超时、Range 续传不被支持，残包不可用。请用稳定方式完整下载并校验大小/SHA 后转入。

## R2. 厂商 iwlwifi 源码（linux-6.1.99-4 候选 commit）——基线构建

- 仓库：`https://github.com/LubanCat/kernel`
- tag `linux-6.1.99-4` → annotated tag `1ac73be6053484d6d4e65fd7aff7bf5283f418a5` → commit `1eb5e0460564d8092d039e1ea817a7be35900ffd`
- 最小要求：该 commit 下 `drivers/net/wireless/intel/iwlwifi/` **完整子树**（含 Makefile/Kconfig/fw/api 等全部文件，非个别 .c）。
- 大小估计：约 15–25 MB（待实测）。
- 用途：作为“无 CSI 改动”基线，用目标 headers 做外部 Kbuild，证明源码/headers/工具链/配置/Module.symvers 链路正确。
- 备选（当子树依赖未被 headers 包导出的厂商专用头文件时）：该 commit 的**完整内核源码**（约 1.5–2 GB git / 数百 MB tar），逐文件补取缺失头；默认不取完整 SDK。

## R3. 目标 headers 完整工作副本（6.1.99-rk3576-4）——外部 Kbuild 目标树

- 板端现成：`/usr/src/linux-headers-6.1.99-rk3576`（含 `.config`、`Module.symvers`）。
- 取得方式二选一：
  1. 从板端 `tar czf` 该目录转出；或
  2. 提供精确的 `linux-headers-6.1.99-rk3576` deb（版本 `6.1.99-rk3576-4`，hold 中的安装版本，**不是** APT 候选 `-7`）。
- 必须包含：`include/`、`arch/arm64/include/`、`scripts/`、生成的配置、顶层 `Makefile`、`.config`、`Module.symvers`。
- 已知哈希（供转出后复核，来自板端只读记录）：
  - `.config` = `2c5e9f5cc02fcdc8333b5875290ec706ea79254caaa8b94dddd08c41b83956cf`
  - `Module.symvers` = `a2345fd42030de0f024a6caa4ec2148ed211e5510ac7047200206b416594b78a`
- 大小估计：deb 约 10–20 MB，解压后约 60–100 MB。
- 备注：headers 内 fixdep/modpost 已核实为 x86-64 ELF，适合 Kali 使用；`.config` 中 `CONFIG_MODVERSIONS` 未启用、CRC 全 0，不能靠 CRC 证明 ABI。

## R4.（条件性）iwiwifi 固件能力核对资料

- 仅当进入“逐组移植 + 固件 capability 门控”阶段需要：当前板载固件 `iwlwifi-ty-a0-gf-a0-72.ucode` 的哈希/TLV/命令版本，以及 IAX 仓库内同名 72 固件的哈希对照。
- 现阶段（基线构建）**不需要**，暂不要求下载；不批量替换固件。

## 无需再请求

- ARM64 交叉工具链 gcc 10.3.1（已在旧任务目录，652 MiB，见 ENVIRONMENT.md）。
- Ubuntu 22.04 基础镜像（已存在，用于 compile.sh）。

## 阻断状态

上述 R1/R2/R3 未到齐前，第一阶段无法开始。按任务要求写此 REQUESTS 并退出等待；无需持续等待 Mac 在线。
