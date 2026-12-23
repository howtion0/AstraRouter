# CSI / FTM upstream provenance

访问与固定版本核查：2026-11-28，2026-12-23 补充。Node 预检代码与原生采集器分别归档。`native/` 保存固定厂商 iwlwifi 子树、CSI 补丁和构建产物。12 月 1 日官方 API 71 固件已通过连续采集实验，固定 firmware commit 与哈希见 [FW71 复核](../../docs/evidence/csi-review/FW71-VERIFICATION.md)。

| 项目 | 固定版本 | 许可与用途 |
| --- | --- | --- |
| [FeitCSI](https://github.com/KuskoSoft/FeitCSI/tree/a86a7d3b02b20aeb42aa11d4b96e6d5493a24763) | `a86a7d3b02b20aeb42aa11d4b96e6d5493a24763`，`.env` 为 2.0.0 | 项目文档 GPL-3.0-or-later；AX210 CSI/FTM 用户态程序 |
| [FeitCSI-iwlwifi](https://github.com/KuskoSoft/FeitCSI-iwlwifi/tree/729678ca0bbcd0234a68d8e3859dfa6ac98e1a38) | `729678ca0bbcd0234a68d8e3859dfa6ac98e1a38` | 仓库 GPL-2.0 标识，具体文件许可与固件许可须分别保留；自定义 backports 驱动 |
| [IAX](https://github.com/fflq/iax/tree/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21) | `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21` | 根 LICENSE 为 MIT，不涵盖其依赖的全部内核驱动/固件；Linux 5.15 AX CSI API |

FeitCSI [安装文档](https://feitcsi.kuskosoft.com/installation_and_upgrade/)要求构建配套驱动，而非只安装用户态程序。[CLI](https://feitcsi.kuskosoft.com/command_line_interface/)分别提供 measure、FTM 等模式，measureftm 模式按延时切换，不能据此承诺持续 AP 无损采集。[Makefile](https://github.com/KuskoSoft/FeitCSI/blob/a86a7d3b02b20aeb42aa11d4b96e6d5493a24763/Makefile)包含 GTKmm、libnl 与 libpcap。[许可](https://feitcsi.kuskosoft.com/license/)。

FeitCSI 驱动的 [Makefile](https://github.com/KuskoSoft/FeitCSI-iwlwifi/blob/729678ca0bbcd0234a68d8e3859dfa6ac98e1a38/Makefile)接受 `KLIB_BUILD` 指向目标 headers。[Makefile.real](https://github.com/KuskoSoft/FeitCSI-iwlwifi/blob/729678ca0bbcd0234a68d8e3859dfa6ac98e1a38/Makefile.real)区分 modules 与 install；install 还涉及 blacklist、depmod、initramfs，不能把它作为无影响的编译检查。最小**待验证**构建入口为目标 headers 下的 `make KLIB_BUILD=<headers> defconfig-iwlwifi-public` 再 `make -j1 KLIB_BUILD=<headers> modules`；在 Kali 交叉构建还需正确 ARM64 工具链/ARCH/CROSS_COMPILE。尚未声称该命令能在此板配置下通过，更未执行 install。

IAX [README](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/README.md)明确描述 AP 模式从关联客户端上行报文提取 CSI，并将当前 AX API 限定在 5.15.x。其采集命令为 `iaxcsi <interface> <file> [TCP host:port]`。不能以现有连接统计代替这类真实 CSI 数据。

Linux wireless [iwlwifi 官方文档](https://wireless.docs.kernel.org/en/latest/en/users/drivers/iwlwifi.html)列出 AX210、monitor 和 AP 支持及 5 GHz AP/LAR 限制。[cfg80211 官方接口](https://docs.kernel.org/driver-api/80211/cfg80211.html)描述驱动能力声明与 PMSR/FTM 接口；声明存在仍需驱动、固件与对端实测。

## 持续 AP 的源码审查结果

FeitCSI [MainController.cpp](https://github.com/KuskoSoft/FeitCSI/blob/a86a7d3b02b20aeb42aa11d4b96e6d5493a24763/src/MainController.cpp#L288) 会删除原接口，建立自有 monitor/AP；`measureCsi` 会关闭 AP 并启动 monitor。[WiFiCsiController.cpp](https://github.com/KuskoSoft/FeitCSI/blob/a86a7d3b02b20aeb42aa11d4b96e6d5493a24763/src/WiFiCsiController.cpp#L50) 在 monitor 接口上使用 vendor nl80211 消息，并写 debugfs 的 `iwlmvm/csi_enabled`。因此不能直接把原版程序放到 router 旁运行来保证持续 AP。

驱动 [defconfigs/iwlwifi-public](https://github.com/KuskoSoft/FeitCSI-iwlwifi/blob/729678ca0bbcd0234a68d8e3859dfa6ac98e1a38/defconfigs/iwlwifi-public) 同时构建 cfg80211、mac80211、iwlwifi、iwlmvm 等模块。本板 cfg80211/mac80211 为内置 y，必须核验符号、API 与替换策略；本任务不安装这套 backports，不运行 FeitCSI 采集，不据此改内核。研究优先转向 IAX 的 AP CSI 数据路径能否局部移植到厂商原驱动。

详细移植输入、候选文件、固件条件、Kali Pi 分阶段验收见 [PORTING.md](PORTING.md)。当前已有可加载的候选补丁、真实 ARM64 模块和单帧样本；但同一加载内的连续 CSI、AP 共存、FTM 与稳定性都未通过，不部署为产品功能。Worker 板端预检及 4 个单测通过，真实证据在 evidence/。
