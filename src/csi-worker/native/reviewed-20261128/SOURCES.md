# 来源与许可

访问日期：2026-11-28。

厂商内核：https://github.com/LubanCat/kernel/tree/1eb5e0460564d8092d039e1ea817a7be35900ffd/drivers/net/wireless/intel/iwlwifi 。完整子树 186 个原始文件，原 blob SHA1/下载 SHA256 见 evidence/vendor-source-manifest.json。此树不是完整 SDK。独立 CSI 移植与审查修复由 Codex 完成；原 Pi 产物保存在任务外只读快照，未继续调用 Pi。

IAX 参考固定 commit：20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21；原仓库来源见既有项目 CSI 文档。使用其 Intel OUI 0x001735/subcmd0x24、header0x4d/data0x4e ABI，未照搬其整套内核、固件或安装脚本。IAX 根 MIT 声明在 licenses/IAX-LICENSE；Linux 驱动各文件保留原 SPDX 和 Intel 版权，licenses/Linux-COPYING 与 GPL-2.0 来自上述厂商 commit。新增内核文件采用 GPL-2.0 OR BSD-3-Clause，collector 为 GPL-2.0-only。

内核 vendor command policy 的必需校验见 https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/net/wireless/core.c#L928 。这是第二轮真实失败定位依据。

目标已装固件72的 SHA256/能力 TLV 见 evidence/firmware-72.json：cap91=true，通知0x8/0xfb版本2；配置命令未单列版本，使用 IAX 的 capability-based fallback。配置版本与通知版本独立判断，不能将不存在的TLV写成已验证声明。
