# PCIe 失联只读诊断

采集：2026-11-28 15:40–15:46 +08:00，板端 `6.1.99-rk3576 #4`。本轮未 bind/unbind、重启、切换供电、修改 GPIO/DT、加载模块或修改 AP。

**后续用户说明：PCIe 卡刚才松动，已经重新插回。** 主协调者另行重新 bind 验证。本目录保留的是重新插回前的失联证据；该物理接触事实不能直接解释 15:25 整机异常重启。

## 实测

- 主 PCIe 控制器 `2a200000.pcie` 启动时和约启动后 595 秒重绑时都停在 `LTSSM 0x3`，最终 `failed to initialize host`。`lspci` 为空，发生在枚举之前，不能归类为 CSI/iwlwifi 固件加载失败。
- AX210 USB 蓝牙 `8087:0032` 仍可见。USB 存在不能证明 PCIe 接触和链路正常。
- live DT：主 PCIe `okay`、1 lane、max-link-speed 2；另一控制器 disabled。供电 `vcc3v3-pcie0` 配置 always-on、3.3V、GPIO0_D3（全局 GPIO27）、启动延时 5000us。GPIO27 实测输出高。reset/disable GPIO 参数见 `live-dt.json`。
- `/sys/fs/pstore` 已空，但 systemd 已将保留日志移到 `/var/lib/systemd/pstore/`。归档 console 60,586 bytes，含大量损坏字节；pmsg 8 bytes 也无可解释复位原因。保存原始 `.bin` 与 SHA256，不修复或猜测其内容。
- 上次启动 journal 可以读到之前正常 Gen2 x1 枚举 AX210、加载原固件；末尾可见 15:23:27 的记录，没有取得可信的 panic/重启原因记录。journal 启动列表存在时间跳变，不按列表中的 2025 日期推断本次发生日期。
- watchdog 设备存在，但 `bootstatus/status/identity/state/timeout` 等 sysfs 文件不可读（不存在）。未打开 `/dev/watchdog`，避免无意启用看门狗。缺少这些字段不能排除看门狗复位。

## 源码解释与限制

[厂商 PCIe 驱动](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/drivers/pci/controller/dwc/pcie-dw-rockchip.c) 的 `rk_pcie_establish_link` 会重置 PERST、训练两轮；失败重试调用普通 regulator disable、等待 1 秒再 enable。默认 PERST 等待 200ms，链路等待至少 2000ms。缺失 `prsnt-gpios` 的日志并非这块板突然出现的唯一故障证据。

[厂商 regulator 实现](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/drivers/regulator/core.c) 在 always-on 约束下不会因普通 disable 真正关电。因此重绑不等于完整给卡断电。板上 debugfs `enable` 仍走普通 enable/disable；本轮没有找到该供电的 `force_disable` 文件，也没有写任何调试接口。

[官方板卡 DTS](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/arch/arm64/boot/dts/rockchip/rk3576-lubancat-3.dts) 与上述供电/复位关键配置一致。此 commit 是已核实的官方候选标签来源，仍不能当作运行内核精确构建 commit 已证实。

用户说明卡松动后，本轮停止进一步复位方案研究，由主协调者检查重新插回后的链路。不根据损坏 pstore 认定供电故障、DDR 故障、CSI 崩溃或看门狗复位。

## 文件

- `kernel-current.txt`：当前启动的 PCIe/供电/pstore 相关内核日志。
- `hardware-readonly.txt`：PCI、USB、GPIO、regulator 快照。
- `reset-evidence.txt`：pstore 目录、历史启动与内核日志、不可用 watchdog 字段错误；EXIT 1 是缺少 sysfs 字段，不是诊断工具崩溃。
- `live-dt.json`：相关 DT 节点及 phandle 解码；只提取启动参数中的复位原因字段，没有保存整个命令行。
- `console-ramoops-0.bin`、`pmsg-ramoops-0.bin`、`pstore-metadata.json`：未经修复的保留日志与完整性信息。
- `sources.json`：官方 URL、访问时间、自算 SHA256 和 Mac 缓存路径。第三方完整源码留在缓存，不复制到 Git 交付目录。
- `SHA256SUMS`：本目录自算文件校验清单，仅用于文件一致性核对。
