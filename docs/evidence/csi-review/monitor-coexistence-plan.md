# 同 PHY AP + monitor 有界诊断（尚未执行）

2026-11-28，board 实际能力支持 AP、monitor，monitor 属软件接口类型。能力声明不证明并存 CSI 可持续。

固定 IAX 的 [set-monitor.sh](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/tools/set-monitor.sh) 会关闭原 WLAN、终止冲突进程并修改信道，不符合本任务保持 AP 上网的约束，不能照跑。其注释并未承诺 AP+monitor 并存。

[Linux Wireless 官方 iw 文档](https://wireless.docs.kernel.org/en/latest/en/users/documentation/iw.html#modifying-monitor-interface-flags) 提供 `flags none` 的替代监控接口诊断方式。板端 iw help 明确：active 会ACK，otherbss 接受其它BSS，control 接收控制帧；本试验均不启用。

候选试验：同现有 WLAN PHY 新增专用 astra-csi-mon、type monitor flags none，仅置up，不设置频道/地址/路由，不运行tcpdump或注入。若名称已存在则拒绝。记录本次ifindex/phy用于安全清理，只删除本次创建且身份仍匹配的接口。以手机当前关联MAC配置CSI过滤，MAC只留板端私有状态，不回Git。采集参数、HT20、单次host10秒截止/最多64样本保持；AP频道必须仍为2437MHz宽20MHz。记录真实手机关联、上网与CSI计数；独立180秒回滚保护。失败即显式停采集、删除专用monitor、恢复stock。

局限：flags none可能不改变固件接收过滤；接口创建成功不等于CSI成功。原始数据仅本任务合法设备的CSI，不采集无线载荷。
