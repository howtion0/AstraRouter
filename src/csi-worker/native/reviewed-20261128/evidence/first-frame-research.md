# CSI 首帧后停止：只读研究记录

日期：2026-11-28。未修改或安装板端固件、驱动。板端由协调者实施单变量实验，本记录不代表持续采样通过。

## 已确认的源码语义

IAX 固定 commit `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`：

- [utils.c](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/mvm/utils.c) 的 `iwl_mvm_send_csi_cmd` 与本移植字段映射一致；两个配置结构去除注释/空白后字段声明一致，v1/v2 未发现布局遗漏。
- [datapath.h](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/fw/api/datapath.h) 将 timer 定义为自动停用前的微秒数，count 为捕获含 channel-estimation matrix 的帧数。
- [activate 脚本](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/tools/iaxcsi-activate.sh) 明确 interval 单位微秒，默认 10000。它仅设 interval/address/enable，不默认启用 TIMER/COUNTER；当前移植强制设置两个限制，是可单独检验的差异。
- [vendor-cmd.c](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/mvm/vendor-cmd.c) 的 complete 路径发送用户态事件后只释放重组缓存，未见必须逐帧发送给固件的 ACK/credit/rearm 命令。不要混淆 netlink 订阅 ACK 与固件流控。
- [flq-mvm.c](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/mvm/flq-mvm.c) 的附加 RX 记录和 expand_header 用于主机时间戳/信道等元数据。其缺失不构成“必须重启连续报告”的已知机制；当前 raw header 的 channel=0 不能据此解读为真实工作信道。

公开 IAX Issues API 本次返回两条 issue：[#1 构建失败](https://github.com/fflq/iax/issues/1)、[#2 选购电脑](https://github.com/fflq/iax/issues/2)。检索未找到可以确证 AX210 firmware72 首帧停止原因的公开上游问题；这不是宣称不存在此类问题。

## 固件同名但不同 revision

| 项目 | 板端现用 | IAX 所附 |
|---|---|---|
| 文件 | iwlwifi-ty-a0-gf-a0-72.ucode | 同名 |
| 大小 | 1499284 bytes | 1499284 bytes |
| 内部版本 | 72.a764baac.0 | 72.daa05125.0 |
| 内部描述 | sandbox/gbenami/typ_6E::a764baac | release/core69::daa05125 |
| SHA256 | aab2f7dfddb0db3ecd096910e552ba53f07200179382c2725e29b6b00409cd4f | 0e6b9e42a20348fd3cf191ff26a59c3521f0e5b388044720e1b5c5a2a9784583 |

IAX 文件来自 [固定 commit 的固件目录](https://github.com/fflq/iax/tree/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-linux-firmware)。下载后实际计算 Git blob 为 `254774c2d19ccd2ddf970ca44bc596603b9fbefb`。

通过官方 linux-firmware [60971a6485ee604c47cc905ff77c583ae001f9df 树](https://kernel.googlesource.com/pub/scm/linux/kernel/git/hansg/linux-firmware/+/60971a6485ee604c47cc905ff77c583ae001f9df/)的 `?format=JSON` 核查，该同名文件的 Git blob 也为 `254774c2d19ccd2ddf970ca44bc596603b9fbefb`。因此 IAX 此文件与官方旧版本相同，不能称其是自制 CSI 固件补丁。

[后续 Intel 更新提交](https://kernel.googlesource.com/pub/scm/linux/kernel/git/hansg/linux-firmware/+/4309412c0d872897dc913c7d2797bb5ce05893ad)的同名 blob 为 `627daf4e89b4b5dd5d757ff2284358a0e241f757`，WHENCE 对 ty72 记录 `72.a764baac.0`。提交说明中出现的 daa05125 与该具体文件实际版本不同，应以文件/TLV和WHENCE为准。

两份实文件有 177 个 TLV，布局一致，总计 3823 个不同字节。差异位于文件头及下列 TLV；能力表 type30 和命令版本表 type48 完全相同：

| TLV index | Type | 文件偏移 | Payload bytes | 不同字节数 |
|---|---|---|---|---|
| 1 | 36 | 108 | 12 | 4 |
| 21 | 19 | 1264 | 1660 | 99 |
| 22 | 19 | 2932 | 32772 | 4 |
| 29 | 19 | 232384 | 32772 | 4 |
| 36 | 52 | 411324 | 13944 | 99 |
| 139 | 19 | 437096 | 1660 | 98 |
| 142 | 19 | 504324 | 32772 | 43 |
| 147 | 19 | 668224 | 32772 | 4 |
| 156 | 19 | 858400 | 1660 | 98 |
| 171 | 19 | 1318988 | 32772 | 1014 |
| 172 | 19 | 1351768 | 32772 | 2321 |

Type19=SEC_RT 运行时段；36=FW_VERSION；52=IML。没有做反汇编，也不能从字节差异推断具体 CSI 修复作用。

## 来源许可与试验边界

官方 [LICENCE.iwlwifi_firmware](https://kernel.googlesource.com/pub/scm/linux/kernel/git/hansg/linux-firmware/+/4309412c0d872897dc913c7d2797bb5ce05893ad/LICENCE.iwlwifi_firmware) 允许不修改的二进制再分发，要求保留 Intel 版权及免责声明；禁止以 Intel 名称背书等。原始文件和许可缓存在 Mac 研究目录，本记录未把固件提交 Git。IAX 根 MIT 不能代替固件许可。

建议试验顺序（均不是已验证结论）：

1. 先保持现用固件，对 TIMER/COUNTER 做单变量有界实验；必须同时有独立 host 硬截止和回滚，不直接照搬 IAX 无限默认值。计数器关闭若仍一帧，仅能排除这组条件，不能宣称固件错误。
2. 若下一步由协调者执行固件 A/B，仅使用上述已核验官方旧文件；保持驱动、AP 参数、手机负载和 CSI 配置相同。使用实验私有 firmware 路径及临时加载窗口，事先保存原路径并在回滚时恢复，不运行 IAX 会移动全部 iwlwifi-{5000,so,ty} 文件的 update-firmware.sh。
3. 切换需确认实际加载版本变为 72.daa05125.0；记录原始通知、重组、发送/保存数量以及手机 DHCP/DNS/HTTPS。试验后恢复 72.a764baac.0 并确认 AP 恢复；不能用“文件已复制”代替实际加载版本。

原始下载清单、两份固件和逐字节比较只在 `/Users/howtion/Library/Caches/AstraRouter/research/csi-first-frame-20261128/`，未包含凭据，未上传 GitHub。
