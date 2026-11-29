# 所需输入（协调者 Mac 下载后转入 inputs/）

状态更新（2026-11-28 基线构建轮）：R2、R3 已到并校验，基线构建通过。以下仅剩 CSI 移植阶段所需。

## 已满足（无需再请求）

- R2 厂商 iwlwifi 子树：`kernel-iwlwifi-1eb5e0460564d8092d039e1ea817a7be35900ffd.tar.gz`（SHA256 已校验，完整 186 文件）。
- R3 目标 headers：`linux-headers-6.1.99-rk3576-4.tar`（SHA256 已校验，.config/Module.symvers 与板端一致）。
- 工具链 gcc 10.3.1、Ubuntu 22.04 构建镜像：均已就位。

## R1（仍缺，CSI 移植阶段必需）完整 IAX 源码

- Git tree：`https://github.com/fflq/iax/tree/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 下载 URL（tar.gz）：`https://codeload.github.com/fflq/iax/tar.gz/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 固定 commit：`20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`
- 大小：39,949,899 bytes（≈38.1 MiB），tree 1236 blob。
- SHA256：由 Mac 下载后计算（非厂商签名）。
- 用途：评审并移植 AP CSI 数据路径（mvm 相关文件），生成独立补丁。
- 现状：仅有 `iax-partial-20d21a7.tar.gz`（23 关键文件），供研究，**不能当完整 IAX**；基线构建不依赖它。

## R4（条件性）固件能力核对资料

- 仅当 CSI 移植进入“固件 capability 门控”阶段需要：板载 `iwlwifi-ty-a0-gf-a0-72.ucode` 哈希/TLV/命令版本 vs IAX 同名 72 固件。现不要求、不替换固件。

## 说明

- 本轮（无 CSI 基线）已按“最新范围优先”完成并退出，未做 CSI 移植。
- 下一阶段开始前需 Mac 补入 R1 完整 IAX 源码。
