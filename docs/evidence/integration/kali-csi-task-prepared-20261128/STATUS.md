# 状态：无CSI厂商 iwlwifi 基线构建通过（编译通过、运行未验证）

2026-11-28。本轮以 reference/INPUTS-READY.md 最新范围为准：仅构建不加 CSI 的厂商 iwlwifi 基线。基线已真实编译通过，未做任何 CSI 移植、未加载、未改 AP。

## 真实结果

- 输入 R2（iwlwifi 子树）、R3（目标 headers）已到并校验 SHA256 与 INPUTS-READY.md 一致；解包后 `.config` 与 `Module.symvers` 哈希与板端记录一致。
- 基线构建 **exit 0**：产出 `iwlwifi.ko`、`dvm/iwldvm.ko`、`mvm/iwlmvm.ko`（ARM aarch64 ELF）。
- vermagic = `6.1.99-rk3576 SMP mod_unload aarch64`（与目标 UTS_RELEASE 一致）。
- depends：iwldvm/iwlmvm → iwlwifi；iwlwifi 无模块依赖（cfg80211/mac80211 为 =y 内建）。
- 符号核对：iwlwifi 179 / iwldvm 119 / iwlmvm 249 个 undefined 符号，**0 未解析**，全部落在目标 Module.symvers（15496 导出）+ 本组 iwlwifi 导出（88，等于板端 88）内。
- 目标 vmlinux 导出含 `__cfg80211_alloc_event_skb`、`cfg80211_vendor_cmd_get_sender`（CSI 移植阶段所需）。

## 关键研究结论（对 PORTING.md 模板的修正）

PORTING.md 给的外部 Kbuild 模板用**绝对 M 路径**，实测在 `dvm/main.c` 报 `iwl-eeprom-read.h` 找不到。根因：iwlwifi 子 Makefile 用 `-I $(srctree)/$(src)/../`，绝对 M 使 `$(src)` 为绝对路径，`$(srctree)/$(src)` 拼接错误。**改用具相对 M 路径**后一次通过：

```sh
make -C build/headers/linux-headers-6.1.99-rk3576 \
  M=../../src/drivers/net/wireless/intel/iwlwifi \
  ARCH=arm64 CROSS_COMPILE=/opt/toolchain/bin/aarch64-none-linux-gnu- -j1 modules
```

## 边界与未做

- 未加载/卸载驱动、未 make install/modules_install/depmod、未改板网络/AP/监管/固件/DT/启动、未重启。
- 未做 CSI 移植（IAX 完整源码仍缺，仅 partial 供研究；本轮范围不要求）。
- `vendor-cmd.o` 未编译（目标 .config `CONFIG_IWLMEI` 未置位，stock mvm/Makefile 按此门控），CSI 阶段需调整构建门控。
- 所有产物未加载，AP/CSI 帧/FTM 运行均未验证。

## 产物

- `artifacts/iwlwifi.ko`、`iwldvm.ko`、`iwlmvm.ko` + `SHA256SUMS.txt`、`verification-report.txt`、`undefined-symbols-check.txt`。
- `logs/baseline-build-summary.log`、`build.log`、`build-exit.log`、`build-commands.log`。

## 结束

按“最新范围优先”：完成无CSI基线即结束退出，不继续移植/安装。下一阶段（CSI 移植）需完整 IAX 源码（REQUESTS.md R1）。
