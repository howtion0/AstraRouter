# CSI vendor command policy 独立复核

日期：2026-11-28。范围：第二轮候选 `iwlmvm` 初始化失败的日志、固定版本厂商源码与订阅协议。只读复核；本次没有加载模块、切换驱动或操作 AP。

## 结论

本轮明确的初始化阻碍是新增 vendor command 的 `policy` 为 NULL。补充 `.policy = VENDOR_CMD_RAW_DATA` 与当前无载荷订阅协议相容。该修改消除的是已定位的注册前检查错误；尚不能据此宣称候选已加载通过、CSI 已采集成功，或 stock core 与候选 MVM 的全部 ABI 已证明一致。

## 失败证据与官方源码

第二轮加载候选 MVM、保留 stock iwlwifi core 时，日志报告 `net/wireless/core.c:934`，PC 为 `wiphy_register+0x70c/0x984`。相关调用链：

```text
wiphy_register
ieee80211_register_hw
iwl_mvm_mac_setup_register
iwl_mvm_start_post_nvm
iwl_op_mode_mvm_start
_iwl_op_mode_start.isra.0
iwl_opmode_register
iwl_mvm_init
```

同一检查在初始化重试中重复出现，尚未进入 CSI 采样。可公开的调用栈摘要见 [trial2-failure-summary.txt](../../../src/csi-worker/native/reviewed-20261128/evidence/trial2-failure-summary.txt)；完整原始日志由 trial 执行者保留在私有诊断目录，避免把寄存器和内存转储提交 Git。

厂商固定 commit `1eb5e0460564d8092d039e1ea817a7be35900ffd` 的 [net/wireless/core.c](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/net/wireless/core.c#L934) 在 vendor command 遍历中检查 `policy` 非空，否则 WARN 并返回 `-EINVAL`。失败候选的 `csi_commands` 初始化只设置 `info` 和 `doit`，未设置 `policy`；这与实际 trace 对应。

[include/net/cfg80211.h](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/include/net/cfg80211.h) 的 `wiphy_vendor_command` 文档及 `VENDOR_CMD_RAW_DATA` 定义允许此非空 sentinel；它表示不采用嵌套属性 policy，而由命令处理函数解释原始载荷。修正后的本地 `csi.c` 已明确设置该字段。

## 订阅协议复核

根据固定版本 [net/wireless/nl80211.c](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/net/wireless/nl80211.c) 的 `nl80211_vendor_cmd` 与 `nl80211_vendor_check_policy`：

1. 没有 `NL80211_ATTR_VENDOR_DATA` 时，传给 `doit` 的是 `data = NULL, len = 0`，不运行载荷 policy 检查。
2. 存在 DATA 且 policy 为 RAW_DATA 时，内核拒绝带 `NLA_F_NESTED` 的属性。RAW_DATA 本身不限制载荷长度，因此命令处理函数仍必须验证。
3. 当前 collector 的订阅请求仅发送 IFINDEX、VENDOR_ID、VENDOR_SUBCMD，没有 DATA。当前 `iwl_mvm_vendor_csi_register` 拒绝非零 `data_len`，因此协议不接受任何非空原始载荷。
4. 不应将 collector 改为发送空的 nested DATA；RAW_DATA 路径也会拒绝这种形式。若未来增加订阅参数，必须同时定义新 schema、长度和权限验证，不能沿用“任意原始载荷”假设。

现有注册函数还检查初始 netns、CAP_NET_ADMIN、固件 CSI 能力/版本、非零 sender port ID，并在锁内限制订阅者和关闭状态。此次 policy 修改不删除这些约束。事件返回的 DATA 内部可包含 CSI 属性；请求 policy 不限制事件输出格式，两者不能混为一谈。

## 结论边界与下一次验收

此 trace 没有提供必须成对替换候选 core/MVM 的证据。仅为了修复 NULL policy 而替换 stock core 会增加变量，不是本结论要求的动作；同时，符号能解析及 insmod 返回成功仍不能证明完整 ABI 或设备初始化成功。

由 trial 执行者重新构建并校验产物后，下一次应先验证 PHY/接口注册、没有新增 WARN、普通 AP 路径正常，再进行有界 CSI 订阅及采样。需要分别记录空载荷订阅成功、非空载荷拒绝、nested DATA 拒绝；无实际样本不能记为 CSI 通过。本报告只确认修复逻辑，不替代这些板端验收。

上述官方链接均于 2026-11-28 访问，固定 SHA 未用浮动分支替代。运行内核的精确构建来源仍遵循 [SOURCE-MATCH.md](../../../src/csi-worker/SOURCE-MATCH.md) 中的限制。

独立 HTTPS 获取的原始文件自算 SHA256（不是厂商签名）：

| 文件 | 原始文件定位 | SHA256 |
| --- | --- | --- |
| `net/wireless/core.c` | 第 934 行 NULL policy 检查 | `23e6d064b8a90188e05f6ab9d67f9a924c8e1ef694dcf3cb30b739847cbc4652` |
| `net/wireless/nl80211.c` | 第 14686 行 policy 检查函数开始 | `fe01cb4a68bcbd28af14b9b19687567a83f317a68b79336099da1378d767408f` |
| `include/net/cfg80211.h` | 第 4976 行 RAW_DATA sentinel 定义 | `6c5ed4a877cd046cc7bddf02a726cfa52887aa78d42df07b6691be4c2a415423` |
