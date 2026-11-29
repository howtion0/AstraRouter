# 交接：无CSI iwlwifi 基线已通过（编译通过、运行未验证）

## 一句话状态

目标 headers + 厂商 iwlwifi 子树已就位并校验，`make` 基线 exit 0，产出 `iwlwifi.ko`/`iwldvm.ko`/`iwlmvm.ko`，vermagic 与目标一致，符号 0 未解析。按“最新范围优先”本轮结束退出；未做 CSI 移植、未加载、未改 AP。

## 已验证的工作构建入口（重要：用相对 M 路径）

在 `scripts/compile.sh` 容器内（工作目录 /task，headers 与源码已解包到 build/）：

```sh
make -C /task/build/headers/linux-headers-6.1.99-rk3576 \
  M=../../src/drivers/net/wireless/intel/iwlwifi \
  ARCH=arm64 CROSS_COMPILE=/opt/toolchain/bin/aarch64-none-linux-gnu- -j1 modules
```

绝对 M 路径会失败（iwlwifi 子 Makefile 用 `-I $(srctree)/$(src)/../`），详见 STATUS.md 与 logs/baseline-build-summary.log。

## 目录布局

- `inputs/`：三个原始包（headers tar、iwlwifi tar.gz、iax partial）+ manifest。
- `build/headers/linux-headers-6.1.99-rk3576/`：目标 headers 工作副本（含 .config、Module.symvers、scripts、include、arch/arm64）。
- `build/src/drivers/net/wireless/intel/iwlwifi/`：厂商 iwlwifi 子树工作副本（含编译产物 .ko）。
- `artifacts/`：三个 .ko + SHA256SUMS.txt + verification-report.txt + undefined-symbols-check.txt。

## 恢复/继续（CSI 阶段，需 Mac 先补 R1 完整 IAX）

1. Mac 把完整 IAX tar.gz（commit `20d21a7f...`）放入 inputs/ 并给 SHA256。
2. `bash scripts/start.sh resume` 恢复。
3. 在 build/src 子树副本上逐组移植 CSI 数据路径（参照 reference/PORTING.md 表），生成独立 patch 放 patches/。
4. 注意：stock `mvm/Makefile` 把 `vendor-cmd.o` 门控在 `CONFIG_IWLMEI`（目标未置位），IAX CSI vendor subcmd 在 `mvm/vendor-cmd.c`，移植需改此门控；同时需核实 `cfg80211_vendor_event_alloc_ucast`/`cfg80211_vendor_cmd_get_sender` 目标 API（已确认符号在 vmlinux 导出）。

## 约束不变

不装/卸/加载驱动、不 make install/modules_install/depmod、不改板网络/监管/固件/DT/启动、不重启、不跑 IAX setup/remake-csi-iwlwifi/update-firmware、不替换内置 cfg80211/mac80211、不监控注入/切 AP、不碰 NPU 与密钥。编译只经 `scripts/compile.sh`（-j1、896MiB/Swap0、只读挂 /opt/toolchain）。产物只标“编译通过、运行未验证”。

## 停止方式

`bash scripts/status.sh` 查状态；`bash scripts/stop.sh` 停止本任务服务并清理本任务编译容器与监控。退出时 ExecStopPost 会自动清理。
