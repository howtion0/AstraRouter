# 交接：第一阶段因输入缺失受阻退出

## 当前状态一句话

本机已完成只读核查，确认 `inputs/` 无 IAX 源码/目标 headers/厂商源码，且本机仅 DeepSeek 出口、无法自行下载；按任务规则写 REQUESTS 并退出。无编译、无驱动改动、无补丁。

## 恢复步骤（协调者把文件放入 inputs/ 之后）

1. 把 REQUESTS.md 的 R1/R2/R3 文件放入本目录 `inputs/`（解包到 inputs/iax、inputs/kernel-iwlwifi 或 inputs/kernel，headers 放 inputs/linux-headers-6.1.99-rk3576）。
2. `cd /home/howtion/tasks/astrarouter-csi-20261128 && bash scripts/start.sh resume`（读独立会话继续）。
3. 到齐后按 reference/PORTING.md 顺序执行：
   - 先复核 inputs 哈希/身份（对照 SOURCES.md 已知哈希）。
   - 在独立工作树（不进 inputs 原地改）复制 iwlwifi 子树。
   - 用 `scripts/compile.sh` 执行外部 Kbuild（模板见 PORTING.md，`-j1`、`ARCH=arm64 CROSS_COMPILE=/opt/toolchain/bin/aarch64-none-linux-gnu-`），先构建**无 CSI 改动基线**。
   - 逐组移植 CSI 数据路径，产物仅声明“编译通过、运行未验证”。

## 关键约束提醒

- 不装/卸/加载驱动、不 make install/modules_install/depmod、不改板网络/监管/固件/DT/启动、不重启任何机器、不跑 IAX setup/remake-csi-iwlwifi/update-firmware。
- 不替换内置 cfg80211/mac80211；不监控注入/切换 AP；不碰 NPU 服务与密钥。
- 编译只经 `scripts/compile.sh`；`--root` 仅用于验证过的离线 deb；只读挂 /opt/toolchain，不改全局 PATH。
- 编译容器内存 896MiB/Swap0/cpuset0,1；`-j1`；监控低于 1.5 GiB 即终止本任务编译并设阻碍。

## 目录/日志

- 文档：STATUS.md、ENVIRONMENT.md、SOURCES.md、REQUESTS.md、HANDOFF.md。
- 核查日志：`logs/stage1-input-check.log`（真实命令与结果、退出码）。
- 服务：`astrarouter-csi-20261128.service`、`astrarouter-csi-20261128-monitor.service`；`bash scripts/status.sh` 查状态，`bash scripts/stop.sh` 停止。退出时 ExecStopPost 会自动停监控并清理本任务编译容器。

## 已知非匹配源（勿误用）

- 旧任务 `lubancat-build-env-20261127/build/kernel-6.1`（46 MiB 稀疏 DTS，HEAD 32112b00，2026-11-17）—— 非 -4，且不得在此树 fetch/sparse。
- `rk3566/sdk/kernel-6.1`（6.1.141，rk3566/rk3568）—— 其他项目 SDK，只读，非 rk3576。
