# CSI Phase2 协调者独立复核与修复任务

2026-11-28；这是用户已授权的下一步修复与真实重编译任务，优先于此前“Phase2完成即退出”的停止句。用户随后明确要求 Codex 接管、不再调用 Pi/DeepSeek。现由 Codex 在 Mac 独立 candidate 树修复 C/测试，再通过既有 Kali 受限容器真实交叉编译；不启动 Pi。不加载/卸载驱动，不改板 AP/路由/固件/内核/监管策略。保留 phases/phase2-pre-review-* 原产物、patch、评审为只读快照。现有原补丁不能直接加载。

## 复核事实与必须关闭的问题

行号对应当前 build/csi-src/drivers/net/wireless/intel/iwlwifi/，以已保存原版patch为准。

### B0：当前候选根本没有可执行的CSI开启控制面

板和匹配headers：CONFIG_DEBUG_FS=y；CONFIG_MAC80211_DEBUGFS未启用，CONFIG_IWLWIFI_DEBUGFS未启用。mvm/Makefile:10仅在后者启用时编入debugfs.o/debugfs-vif.o。新增 CSI 控制代码全在 mvm/debugfs.c，当前构建不包含这些函数，csi_cfg默认关闭，故不能声称候选可采集。板现有/sys/kernel/debug/ieee80211/phy0存在，但无iwlwifi debugfs目录。

要求：选一个受权限保护、默认关闭、只在能力支持时存在的最小控制面，并证明对应函数真的编入ko。不得以强开MAC80211_DEBUGFS、替换内置cfg80211/mac80211或改整板内核解决。可评估本模块自己的CSI debugfs目录（CONFIG_DEBUG_FS=y下独立编译/lifetime对称），或明确校验策略与cap权限的窄vendor配置命令；必须记录兼容采集器所需的路径/协议。不能只修改评审文字。

### B1：重组完整性有实质错误

mvm/csi.c:357 的 `idx >= ARRAY_SIZE(...)-1` 在17槽(header+16chunk)时拒绝idx16，应覆盖合法边界，不能只将上限文档改15掩盖。

csi.c:295-296遇缺中间页break，:317仍发送已累积前缀；:362仅根据当前chunk的num==idx触发完成，没有保存本次期望总数/已收序号，也未核对不同chunk的num一致，乱序/缺块/跨帧混合可能被上报为完整CSI。zero chunk_size会提前终止发送循环且可发送空data事件。header新到时旧slot冲突仅free并丢掉新header，进一步丢帧。

要求：真实、有界collection状态机；新header清理旧集合并开始新集合；验证num/idx一致、连续性或完整位图；异常整帧丢弃；完整非空样本才上报；16块边界可验证。区分无序可支持与明确定义丢弃，不可误发部分数据。disable、restart、timeout/abort、设备free必须清空partial及状态。

### B2：配置锁与SAFETY-REVIEW描述不符

mvm/debugfs.c:1927/1970/2010/2042/2081 的count/timeout/frame_types/interval/addresses写没有mvm->mutex；addresses先写num_filter_addrs后拷贝数组，send_csi_cmd并发可能读到混合配置。rate_n_flags由debugfs_create_u32直接暴露同样无这把锁。reads也应取一致snapshot。

:1887、1933、1976、2016、2048、2090在未检查count==0前访问buf[count-1]；原有MVM_DEBUGFS_WRITE_WRAPPER（debugfs.h:13-25）不拦截0，存在下标越界。不得仅凭“debugfs root-only”忽略。

csi_enabled先改flags再发送FW命令，发送失败不还原，实际启用状态与声明不一致。disable不立即free partial。要求把状态和配置更新纳入一致锁、有效范围/空写检查，发送失败保持已知状态，明确固件未运行时配置pending与真正active的区别。

### B3：notifier/list 生命周期可能悬空

csi.c:71-74 notifier注册返回仅WARN；ops.c:66先注册notifier，:68 iwl_opmode_register失败后未反注册，模块init失败时回调可能指向释放的模块代码。

csi.c:138把mvm加入全局list，在mac80211.c:628附近调用、随后ieee80211_register_hw可能失败；ops.c:1362-1372失败路径释放hw却未执行csi_free，留下全局notifier可访问的悬空mvm。csi_list也未在对象分配时INIT_LIST_HEAD，csi_free:206的list_empty不能识别零初始化list，早期stop/init_dbg路径存在潜在NULL访问。请逐条检查所有start失败、mei延期、重复free、normalstop、模块init失败路径。

要求：注册返回错误传播/回滚；有明确initialized/registered状态或早期INIT_LIST_HEAD+list_del_init；所有失败路径对称移除，释放前与notifier遍历同步。清页应发生在RX异步工作已同步停止或同一锁保护后，并记录该保证所在代码。

### B4：订阅者锁/namespace与长度边界

csi.c:105订阅写portid、:153/160发送读portid不持notifier的csi_device_list_lock，SAFETY-REVIEW说锁保护访问不准确。先取安全snapshot，不能在spinlock中做GFP_KERNEL分配。NETLINK_URELEASE还应匹配正确network namespace，避免不同namespace相同portid误清/误发；订阅接口权限、flags/policy与socket生命周期请核查。

csi.c:156/170累积data_len并nla_reserve，缺显式Netlink attribute长度上限。不要只写“每页4K”：rxb page_order可能影响实际页大小，而且16*4096已接近/超出u16 nla_len表示范围。设置合理总字节上限，checked add，与NLA_HDRLEN等结构边界一致，超限整帧拒绝；header长度也需受同样约束。

## 真实固件只读证据（不需换固件）

当前板 `/lib/firmware/iwlwifi-ty-a0-gf-a0-72.ucode`：1499284字节，SHA256 `aab2f7dfddb0db3ecd096910e552ba53f07200179382c2725e29b6b00409cd4f`。

依据厂商源码commit `1eb5e0460564d8092d039e1ea817a7be35900ffd` 的 fw/file.h:119-149 header/TLV，:161 capability结构，:919-930 command-version结构，及iwl-drv.c capability index*32解析。完整177个TLV、无截断：cap90=false、cap91=true；TLV48条目 group8/cmd0xFB notificationVersion2、cmdVersion99；group5/cmd0x14和group8/cmd0xFA未单列版本。`firmware-72.json`提供原始结构化结果。V2门控有真实依据，但未声明命令版本不能伪造成实测；核对相应内核lookup/fallback语义与IAX来源。

## 测试与交付

1. 先读本review和现有源，逐项给出修复计划/影响面；保留LAR、AP、FTM、内置无线栈不变。
2. 真实C逻辑的边界测试覆盖：0字节write、无header、缺中间chunk、重复/乱序、num变化、idx16、idx17、chunk超长/0长、NLA总长、disable/restart/free中途状态，和注册失败释放。可用小型host C harness/KUnit接口或精确提取的共享纯C校验函数；测试不得只重复Python伪模型。输入合成仅用于单元测试，不能计为真实CSI样本。能实做并发/锁验证则保存工具结果，不能实做则明确静态结论而非测试通过。
3. 所有解包/构建仍经已有scripts/compile-phase2.sh受限容器：-j1、CPU上限2、memory预算原设置、swap0、宿主保留内存。不要自己另建无限资源构建服务。
4. 保存新patch（可另命名phase2-fixed）、测试源/脚本/日志/退出码、修复矩阵、实际编入控制面的nm/strings或对象列表证据、ARM64/vermagic/符号差集/哈希。不覆盖原只读快照。
5. 更新STATUS/HANDOFF/SAFETY-REVIEW，逐条引用真实代码证据；若还有未解决项直说，不能只改评审隐藏缺陷。结束时仍只能标“编译与指定测试通过，未加载/实机CSI未验证”。
6. 若缺完整collector IAX/libnl资料，列精确固定commit URL与文件路径REQUESTS，Mac获取后供受限构建使用；不要下载大SDK，也不运行上游整套安装脚本。
