# IAX → RK3576 CSI 局部移植研究任务

2026-11-28。状态：已形成候选补丁、完成交叉编译和受控加载，能取到真实 CSI 单帧；**同一加载内的连续采集未通过，仍未定为可部署方案**（2026-11-29 更新）。持续 AP 是必须保持的产品目标。不得运行上游 setup、remake-csi-iwlwifi、update-firmware，不运行 make install / modules_install / depmod，不卸载正在工作的 iwlwifi，不重启板。

## 固定输入和空间

- IAX 固定 commit：`20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`。
- 源码：[GitHub](https://github.com/fflq/iax/tree/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21)，[完整 tar.gz](https://codeload.github.com/fflq/iax/tar.gz/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21)。Mac 下载、计算 SHA256，再传 Kali；压缩包哈希不是厂商发布签名。
- GitHub tree 实测 1236 个 blob、39,949,899 bytes（约 38.1 MiB，不含文件系统开销）。初步为源码+两份工作树+小型产物预留 1 GiB，构建前以实际依赖、headers 和工具链占用重新估算。此数不包含完整 Linux 源码/SDK；不下载完整 SDK。
- Mac 直连 codeload 的一次 60 秒请求在收到 1,597,459 bytes 后超时；该残包不能使用，未记录为有效下载。关键固定版本原始文件已用 HTTPS 读取完成。
- 目标：ARM64 / Debian 12 / `6.1.99-rk3576`，当前 AX210 `8086:2725`，加载 `iwlwifi` / `iwlmvm`；当前固件 `72.a764baac.0`。
- 目标 headers：`/usr/src/linux-headers-6.1.99-rk3576`，有 `.config` 和 `Module.symvers`。`CONFIG_MAC80211=y`、`CONFIG_CFG80211=y`、`CONFIG_IWLWIFI=m`、`CONFIG_IWLMVM=m`、`CONFIG_DEBUG_FS=y`。
- 必须找到与运行内核匹配的厂商 iwlwifi 源码和构建来源；不能把普通 upstream 6.1.99 当成厂商内核相同源码。headers 是否含源码、host 工具是否可在 Kali x86 运行也须核实。

## 已看到的真实数据路径

以下路径均相对 `iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/`，只是审查范围，并非完整、已验证补丁清单。

| 文件 | 审查内容 |
| --- | --- |
| `fw/file.h` | 固件 CSI_REPORTING capability 90 / CSI_REPORTING_V2 91 |
| `fw/api/location.h` | LOCATION_GROUP 中 CSI header 通知 0xFA、chunks 通知 0xFB；chunk V1/V2格式 |
| `fw/api/datapath.h` | 信道估计配置命令定义；实际发送函数位于 `mvm/utils.c`，需核实命令版本 |
| `mvm/mvm.h` | CSI 配置、chunk 缓冲、订阅 portid 与版本状态 |
| `mvm/debugfs.c` | csi_enabled/count/timeout/frame_types；V2 interval/addresses；固件 capability gate |
| `mvm/ops.c` | 注册 CSI RX 通知与通知版本 |
| `mvm/utils.c` | `iwl_mvm_send_csi_cmd` 实际发送配置命令（受 vendor cmds 构建开关控制） |
| `mvm/vendor-cmd.c`、`iwl-vendor-cmd.h` | vendor subcmd `0x24`；CSI header 属性 `0x4d`、data `0x4e`；组包并发送到订阅者 |
| `mvm/mac80211.c` | 固件恢复后恢复 CSI 配置 |
| `mvm/rxmq.c`、`mvm/flq-mvm.c`、`mvm/flq-mvm.h` | RX 元信息、CSI header 扩展；需要证明关联关系与 ARM64 访问安全 |
| `mvm/Makefile` | vendor-cmd 与新增对象的构建条件 |

用户态 `csi/iaxcsi/cpp` 使用 C++14、pthread、libnl-genl-3.0，通过 `iaxcsi <interface> <file> [TCP host:port]` 接收实际 CSI。AP 模式采集关联客户端的上行流量；不能保证静默设备持续发包，也不能把被动采样频率写成每设备保证值。

原版 IAX 仍包含 cfg80211/mac80211 backports；其 defconfig 把两者设为模块，不适合直接替换本板内置栈。目标是**在匹配厂商源码上仅移植必需的 CSI 数据路径**，而非重用整套 backports。能否最终只产出 iwlwifi/iwlmvm 需要编译和符号审查，尚未确认。

## 必须排除与核实的差异

1. 保留现有 AP、频段与监管逻辑。IAX `mvm.h` 混有让 LAR 判断直接 false 的改动，不能作为 CSI 必需变更一起复制。monitor 注入调速也不是持续 AP CSI 的必要前提。
2. 板端已只读核实：headers 有 `cfg80211_vendor_event_alloc_ucast` 内联接口与 `cfg80211_vendor_cmd_get_sender`；Module.symvers 有 `__cfg80211_alloc_event_skb` 和 `cfg80211_vendor_cmd_get_sender` 导出。这支持继续研究局部适配，但尚非完整兼容证明。检查 `cfg80211_vendor_event_alloc_ucast`、`cfg80211_vendor_cmd_get_sender` 等目标 API 与导出符号；若缺少，优先使用目标现有 API 完成窄适配，不能静默替换内置 cfg80211。
3. `flq-mvm.c` 的部分 header 扩展代码包含固定偏移、强转指针访问以及异步 RX 元信息记录。需检查接收长度、对齐、字节序、并发与同一报文关联；不要把可能错配的 MAC 作为可靠设备身份。
4. 仅当固件 capability 与命令版本支持时才开放 CSI。仓库包含 ty-a0-gf-a0 的 59/62/63/66/67/68/71/72/73/74 等固件文件，不代表全部匹配当前驱动，也不代表板上同名 72 文件与其相同。先核对哈希、TLV、命令版本与来源许可，不批量替换固件。
5. IAX 文档声明 AX API 基于 Linux 5.15；目录又含较新 backport API，不能以目录名推定其与厂商 6.1 API一致。实际 diff 和构建错误才是移植证据。

## 给 Kali Pi Agent 的第一阶段验收

只允许：审查、生成独立补丁、安装必要普通构建依赖、在隔离工作树构建。所有依赖先经 Mac 获取转入；初始 `-j1`、最多 2 逻辑 CPU，RAM预算不超过3GiB、系统至少1.5GiB可用，遵循父任务的 cgroup 和资源监测要求。

第一步构建一个**不加 CSI 改动的厂商 iwlwifi 基线**，证明目标源码、headers、工具链、配置和 Module.symvers 正确。若仅 headers 中的预构建工具为 ARM64，不能直接在 Kali x86 运行，需在工作副本重建 host 工具或采用已验证的对应构建树。

待基线通过后才逐组移植。预期标准外部 Kbuild 入口为：

```sh
make -C "$TARGET_BUILD" M="$TASK_SOURCE/drivers/net/wireless/intel/iwlwifi" \
  ARCH=arm64 CROSS_COMPILE=aarch64-linux-gnu- -j1 modules
```

这是**待目标源码确认的入口模板**，不是已经通过的命令。依赖候选含 make、host GCC、ARM64 GCC/binutils、必要的 flex/bison、libelf-dev，以及源码要求的 Kbuild host 依赖；按日志确认，不擅自替换全局编译器/Python/PATH。不要套用 IAX 的 CPTCFG backport Makefile 直接构建厂商驱动。

保存：完整命令/退出码、patch、目标 source commit/配置哈希、Module.symvers 哈希、产物 SHA256、`file`/`readelf`/`modinfo` vermagic/depends、undefined symbols 与目标导出符号比对。未加载产物只能标记“编译通过、运行未验证”。父协调者另排 AP 有回滚的驱动替换、真实 CSI 帧解析、AP 吞吐/时延/丢包对照；本任务不提前声称完成该阶段。
