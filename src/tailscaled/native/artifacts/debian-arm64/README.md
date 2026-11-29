# Debian ARM64 预编译产物

这两个 `.deb` 是 Debian 分发的预编译包，**不是 AstraRouter 从源码编译的产物**。它们与现有 `vendor/wireguard/` 缓存逐字节一致；复制到模块目录是为了让源码与对应分发产物放在一起，没有删除原缓存或重新安装板端程序。

- `wireguard-go_0.0.20220316-1+b4_arm64.deb`，755,212 bytes。
- `wireguard-tools_1.0.20210914-1+b1_arm64.deb`，89,272 bytes。

固定 Debian 下载 URL、Source 字段和 Built-Using 见 [PACKAGES.json](PACKAGES.json)，哈希见 [SHA256SUMS](SHA256SUMS)。原二进制通过签名 Packages 索引的校验记录保留在根 `docs/evidence/wireguard/`；源码下载和复现状态见 [../../README.md](../../README.md)。

本模块保留两个主程序的完整原始源包与 Debian packaging。wireguard-go 的静态链接依赖对应源码可从 Debian 官方获得：

| Built-Using 源包 | 官方精确版本源码 |
| --- | --- |
| golang-1.19 `1.19.8-2` | [Debian source](https://sources.debian.org/src/golang-1.19/1.19.8-2/) |
| golang-go.crypto `1:0.4.0-1` | [Debian source](https://sources.debian.org/src/golang-go.crypto/1:0.4.0-1/) |
| golang-golang-x-net `1:0.7.0+dfsg-1` | [Debian source](https://sources.debian.org/src/golang-golang-x-net/1:0.7.0%2Bdfsg-1/) |
| golang-golang-x-sys `0.3.0-1` | [Debian source](https://sources.debian.org/src/golang-golang-x-sys/0.3.0-1/) |

以上页面于 2026-11-28 实际访问确认。依赖的完整源码未重复放入本目录；对应上游 BSD 版权声明保留在 `../../licenses/`，来源和哈希单独记录。主程序本身的许可仍按各自 LICENSE/COPYING、Debian copyright 与源文件声明处理。

校验：

```sh
cd src/tailscaled/native/artifacts/debian-arm64
shasum -a 256 -c SHA256SUMS
```

不要在 Mac 安装这些 ARM64 Linux 包；它们不含私有 WireGuard 配置或设备私钥。
