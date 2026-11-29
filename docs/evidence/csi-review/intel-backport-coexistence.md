# Intel backport 与内置无线栈：固定源码核查

2026-11-29，只读取源码，无构建、无板端修改。

结论：官网所说自包含包并不证明能与已初始化的内置 cfg80211/mac80211 同时运行。对本板 `CONFIG_CFG80211=y`、`CONFIG_MAC80211=y`，当前整套替换路线仍需要更换内核配置并启动新内核；不能靠安装模块、blacklist 或容器移除内置无线栈。

官网 [Integration Guide](https://intel.github.io/Intel-wireless/build/) 描述包自带 cfg80211/mac80211；[Native Build](https://intel.github.io/Intel-wireless/build/native-build/) 推荐 `release/core24.80`。此次从官方镜像固定该分支到 `f9618cfd3464939e7dee08521cb95867a5d19a15`，不使用浮动分支作代码结论。

## 决定性运行时冲突

- [backport net/wireless/sysfs.c](https://kernel.googlesource.com/pub/scm/linux/kernel/git/iwlwifi/backport-iwlwifi/+/f9618cfd3464939e7dee08521cb95867a5d19a15/net/wireless/sysfs.c)：180 行类名仍为 `ieee80211`，190 行调用 class_register。厂商内置 cfg80211 同样注册此类；不是仅改一个 C 符号名就能产生第二个同名系统类。
- [backport core.c](https://kernel.googlesource.com/pub/scm/linux/kernel/git/iwlwifi/backport-iwlwifi/+/f9618cfd3464939e7dee08521cb95867a5d19a15/net/wireless/core.c)：2131 行开始初始化；wiphy_sysfs_init 失败即清理退出。2151 行 debugfs 根仍叫 `ieee80211`，也没有独立命名空间隔离。
- [backport nl80211.c](https://kernel.googlesource.com/pub/scm/linux/kernel/git/iwlwifi/backport-iwlwifi/+/f9618cfd3464939e7dee08521cb95867a5d19a15/net/wireless/nl80211.c)：20680 行 family 名取 NL80211_GENL_NAME，23701 行注册；同提交 uapi 定义仍为 `nl80211`。
- [厂商固定 genetlink.c](https://github.com/LubanCat/kernel/blob/1eb5e0460564d8092d039e1ea817a7be35900ffd/net/netlink/genetlink.c#L420)：genl_register_family 检查已有同名 family，存在即返回 `-EEXIST`。这是共享内核的注册表；netnsok 不会给第二套 family 创建独立注册表。

## 符号前缀不等于两套栈隔离

固定包的 backport.h 定义 LINUX_BACKPORT 前缀供显式 compatibility helper 使用。Makefile.kernel 强制包含该头；export.h 没有把所有 cfg80211/mac80211 导出符号统一重命名。core.c 的 wiphy_register/wiphy_new_nm 仍按原名导出，cfg80211.h 没有这两个入口的前缀映射。即使另行给所有导出函数加前缀，也不能解决上面的字符串类名和 Generic Netlink family 冲突。

包中 checks.h 带有禁止 built-in 的提示，但其条件存在重复 CPTCFG 的疑点；本结论不依赖此检查会不会触发。源码未证明一种可原样共存模式，未做加载实验。

## 对部署的影响

使用未修改的整套 backport 时，需要运行一个不内置现有无线栈的内核：例如改成模块并保证原栈及依赖完全卸载，或关闭原栈并按 backport 的目标要求配置。现板 y 配置不能运行时转为 m。更改源码以同时容纳两套栈还要处理用户态协议、sysfs、netdevice 和其他共享对象，已超出安装这个自包含包的含义。

这不排除继续向厂商内置栈适配局部 iwlwifi/iwlmvm；但那是局部移植路线，不能直接把新的整套模块接到旧 ABI 上。

## 可追溯取证

少量源码缓存于 `~/Library/Caches/AstraRouter/research/intel-backport-core2480/`。manifest*.json 记录固定 URL、文件大小与自算 SHA256；vendor/manifest.json 记录厂商对照来源。SHA256 仅用于本次文件一致性，不冒称厂商发布的校验值。官方 git.kernel.org 当次 TLS 连接失败，使用 kernel.googlesource.com 官方镜像取得固定版本。
