# AX210 PCIe 配置与 Kali Pi 委派准备

核查日期：2026-11-28。只读核查，未重启、修改 DT、启动编译或调用付费推理。

## 板端 PCIe

- 运行 kernel `6.1.99-rk3576`；dpkg image/headers 均 `6.1.99-rk3576-4`。
- live DT `pcie@2a200000`: okay / Gen2 / 1 lane；`pcie@2a210000`: disabled。
- reset GPIO2_B1 active high；vcc3v3-pcie0 3.3V、always-on、启动延时5000us。官方固定源码供电 GPIO0_D3 active high。
- `/boot/uEnv/uEnv.txt` 中 SATA overlay 注释。无需为 PCIe Wi-Fi 开启 SATA overlay。
- 父协调者重新 bind 后已出现 PCIe Gen2 x1 link、Intel AX210 `0000:01:00.0`、firmware `72.a764baac.0 ty-a0-gf-a0-72.ucode` 和 wlan0。此结论只覆盖枚举和驱动初始化，不能代替 AP/CSI/FTM 验收。

官方来源（当日访问）：
- https://doc.embedfire.com/linux/rk3576/quick_start/zh/latest/doc/interface/mini-pcie/mini-pcie.html ：Gen2 x1，半高/全高，mSATA 复用；明确不支持热插拔，后续安装/拆卸须断电。
- https://doc.embedfire.com/linux/rk3576/quick_start/zh/latest/doc/baidu_cloud/update_history.html ：20250721/-4 修复 pcie0 disable 初态导致 rfkill；20260424/-7 修复 headers 残留 x86 编译工具。当前 -4 不等于最新 -7，不升级内核冒充驱动验收。
- https://github.com/LubanCat/kernel/blob/32112b00d20a7b72b59ad21b068c1541da6fc0d2/arch/arm64/boot/dts/rockchip/rk3576-lubancat-3.dts ：官方锁定源 reset GPIO2_B1、disable GPIO4_C7、供电 GPIO0_D3，与上述 live DT 局部一致；此源码 commit 不能据此认定与运行内核完全同版。

## Kali Pi 与编译环境

原始安全快照：`kali-pi-readiness-20261128.txt`。

- Pi `/home/howtion/.local/bin/pi` -> `@earendil-works/pi-coding-agent/dist/bundle/cli.js`，版本1.5.2。
- 设置中的默认 provider/model 为 deepseek/deepseek-v4-pro；帮助支持 `--print --mode json --session-dir --continue --offline --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates`。
- `pi auth check --provider deepseek --model deepseek-v4-pro --json --no-refresh` 返回 ready/api_key；仅说明本地凭据解析 ready，本轮未调用模型验证网络/余额/模型服务。
- 旧任务 `/home/howtion/tasks/lubancat-build-env-20261127` 已收尾，Pi/monitor inactive，launcher exit0。Linger=yes。旧容器退出137但 OOMKilled=false，不能归因 OOM。
- 旧 `scripts/start-agent.sh` 用 systemd-run 用户服务；launch-agent.sh 传 TASK/EXECUTION/COORDINATOR_NOTE，原始选项已保存快照。不要直接重跑旧 TASK，它仍含过时的未授权板端状态。
- 下一次应创建独立 CSI 持久任务目录，复用安装与工具链，待父协调者确定 IAX/AP 局部补丁路线后再派发；本次未新建/启动任务。
- 工具链 `/home/howtion/tasks/lubancat-build-env-20261127/build/toolchain/bin/aarch64-none-linux-gnu-gcc`，10.3.1，target aarch64-none-linux-gnu；sysroot 同目录 ../aarch64-none-linux-gnu/libc。
- Ubuntu22.04 旧容器已装编译依赖但当前停止。旧源码仅稀疏 DTS，不具备完整内核构建树；板 -4 headers 的 host 工具架构须逐项确认，与目标 kernel/Module.symvers 匹配才能构建 CSI 模块。

## 资源可行性（不是已生效的新限额）

当前 Kali MemAvailable 约3.0GiB，SUnreclaim约0.96GiB，Percpu约375MiB，PSI avg10/60/300均0；磁盘可用24GiB，inode使用20%。不重启、不清缓存、不终止其他项目。

拟编译 cap 1GiB、Swap0、-j1、2CPU可作小范围模块构建尝试，但不能保证构建成功。若同时 Pi512MiB+monitor64MiB，合计1.5625GiB，当前余量不足以保证始终保留1.5GiB。可先评估 Pi384MiB+monitor32MiB（合计1.40625GiB）或继续降低编译上限；实际启动前重新采样，留额外波动余量，硬性保证1.5GiB余量，不能只依据单次快照。必须设置并查询 cgroup/memory.max/memory.swap.max/cpu.max/cpuset.cpus.effective；旧服务上限不是新任务已生效的证据。

24GiB磁盘不宜盲下完整 SDK；只获取已选补丁及匹配的最小构建依赖。旧工具链可复用，不能假设板 headers 的 x86 工具直接能在 ARM 板运行。
