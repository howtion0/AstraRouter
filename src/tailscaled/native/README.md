# WireGuard 原生源码与 Debian 构建来源

本目录按用户要求保留真实第三方源码，未修改上游实现。**板上当前安装的是 Debian ARM64 二进制包，不是本项目从这些源码重新编译的产物。** 源码整理/解包/哈希验证已完成；源码构建、从源码产物替换板端程序未执行。

| 当前二进制包 | 对应 Debian 源包 | 本目录源码 |
| --- | --- | --- |
| wireguard-go `0.0.20220316-1+b4` | wireguard-go `0.0.20220316-1` | [sources/wireguard-go](sources/wireguard-go) |
| wireguard-tools `1.0.20210914-1+b1` | wireguard `1.0.20210914-1` | [sources/wireguard-tools](sources/wireguard-tools) |

映射已从已有 `.deb` 的 `Source:` 字段实读核对。`+b4` / `+b1` 是 Debian 二进制重构建修订，不是新的上游源码版本。下载文件的固定 URL、大小、SHA256 与展开后逐文件清单见 [SOURCES.json](SOURCES.json)。官方浏览入口：[Debian wireguard-go](https://sources.debian.org/src/wireguard-go/0.0.20220316-1/)、[Debian wireguard](https://sources.debian.org/src/wireguard/1.0.20210914-1/)，访问日期 2026-11-28。

## 目录

- `archives/`：两个原始 `.dsc`、两个 upstream orig 压缩包和两个 Debian packaging 压缩包；合计约 243 KiB。保留 DSC 签名文本。原始包的 SHA256/大小已与 DSC 匹配；**本次 Mac 会话没有验证 DSC OpenPGP 签名**，不能把这一步称为已验证签名。
- `sources/`：248 项、约 1.0 MiB，可直接阅读的上游源码及原 Debian packaging。**保持 pristine，尚未应用 Debian quilt patches**。补丁本身完整保留在 `debian/patches/`，不是丢弃或假装无补丁。
- `fetch-sources.py`：验证所有原始包与展开文件，`--fetch` 仅在缺包时在 Mac 下载固定 URL；不安装任何东西。
- `.work/`、`build/`：忽略 Git 的未来工作副本/产物目录。不要在 pristine `sources/` 下编译或更新版本文件。

## 许可证

- wireguard-go：MIT，见 [LICENSE](sources/wireguard-go/LICENSE) 与 [Debian copyright](sources/wireguard-go/debian/copyright)。Go 外部依赖有各自许可，当前源码快照不包含 Go 标准库和外部模块完整源码。
- wireguard-tools：主要 GPL-2，完整文本见 [COPYING](sources/wireguard-tools/COPYING)。`src/netlink.h`、embeddable library 等存在 LGPL-2.1+；[LGPL-2.1 全文](licenses/LGPL-2.1.txt)另保留一份；部分文件为 MIT/ISC/双许可，按 [Debian copyright](sources/wireguard-tools/debian/copyright) 和源文件声明处理，不能把整个目录统称 MIT。
- 本地适配脚本和说明不改变第三方源码许可；上游归属与版权声明保留。

## 下载和核验（Mac）

```sh
python3 src/tailscaled/native/fetch-sources.py
# 仅当原始包缺失：
python3 src/tailscaled/native/fetch-sources.py --fetch
```

对应 Debian 预编译产物已复制到本模块 [artifacts/debian-arm64](artifacts/debian-arm64/README.md)，原仓库 `vendor/wireguard/*.deb` 缓存同时保留，安装脚本保持兼容。其精确版本/大小/哈希见 [../PACKAGES.json](../PACKAGES.json)。既有包的下载和离线安装入口见 [模块 README](../README.md)。二进制已经通过 Debian signed Packages 索引的独立校验；这不能替代本目录源包的签名验证。

## 展开已应用 Debian 补丁的工作树（Linux）

使用已准备的 Debian 开发环境和 dpkg-source。所有包/依赖先在 Mac 下载、校验，再转入 Linux；这里的命令不会联网或安装系统包。不要覆盖已存在的工作树。

```sh
cd src/tailscaled/native
python3 fetch-sources.py
mkdir -p .work
# 环境需已有 dpkg-dev；dpkg-source 将按 quilt 格式应用 debian/patches。
dpkg-source -x archives/wireguard-go_0.0.20220316-1.dsc .work/wireguard-go
dpkg-source -x archives/wireguard_1.0.20210914-1.dsc .work/wireguard-tools
```

若签名检查缺少 Debian 开发者 keyring，先补齐可信 keyring/验证环境，不把未验证状态写成通过。此处保存的是原 DSC 与哈希，可供 `dscverify` 在具备 keyring 的环境独立验证。

## 构建入口和环境限制

**未执行下列构建，也不承诺逐字节复现已安装 Debian 包。** 当前 Mac 为 Darwin ARM64，实测 Go 1.27.0，且没有 dpkg-source；不是这两个 Debian ARM64 包的原构建环境。重建应交 Linux 构建端，以 `-j1` 和既有资源限制执行，不改全局编译器或 PATH。

Debian 原构建规则保留在两个 `debian/rules`，构建依赖保留在 `.dsc` / `debian/control`：

- wireguard-go：debhelper-compat 13、dh-golang、golang-go >= 1.18、Debian x/crypto、x/net、x/sys 开发包。原已安装 `+b4` 包的 `Built-Using` 为 Go `1.19.8-2`、golang-go.crypto `1:0.4.0-1`、golang-golang-x-net `1:0.7.0+dfsg-1`、golang-golang-x-sys `0.3.0-1`。原上游 go.mod 指向另一组 2022 pseudo versions；直接 `go build` 与 Debian 包规则不等价。
- wireguard-tools：debhelper-compat 13、pkg-config、systemd 构建依赖，加标准 Debian build-essential/dpkg-dev 工具链；核心 `wg` 是 C 程序。完整 Debian package 构建还包括 wg-quick、completion、unit 等，不能只构建 `wg` 就称完成整个 Debian 包复现。

在预置依赖的 **Linux ARM64** 环境中，工作树内先做依赖检查，再构建，构建不安装：

```sh
cd .work/wireguard-go
# 不自动下载；缺依赖即报告并返回协调端。
dpkg-checkbuilddeps
DEB_BUILD_OPTIONS=parallel=1 dpkg-buildpackage -b -us -uc

cd ../wireguard-tools
dpkg-checkbuilddeps
DEB_BUILD_OPTIONS=parallel=1 dpkg-buildpackage -b -us -uc
```

在 Kali x86_64 交叉构建需额外准备目标架构的 Build-Depends/工具链，不能只给 `-aarm64` 就假定依赖正确。这里只记录路线，未修改宿主机以模拟 Debian，也未启用特权容器。

只研究核心 `wg` 时可在独立工作树使用 `make -C src -j1`（目标 ARM64 的原生 Linux 编译器），产物为该树 `src/wg`；交叉编译需明确 ARM64 `CC` 和 sysroot。这是核心工具构建，不等于完整 Debian package 构建。

新产物必须记录编译器/依赖版本、退出码、日志、`file`/`readelf` 和 SHA256，再单独验收；不要覆盖当前 `/usr/bin/wg`、`/usr/bin/wireguard-go` 或重启隧道。本目录没有私钥、peer 私有配置或安装后运行脚本。
