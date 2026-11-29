# 三次独立窗口，各一帧

2026-11-28，继首次成功和手机共存窗口后，再次只读获取 `rearm-20261128` 的样本。三个窗口都只有一条实采记录；其中 rearm 窗口执行了三次显式 0→1，但执行者报告仅第一轮产生事件，后两轮 headers/chunks/sent 无增加。**不是连续三帧流，也不能推算采样帧率。**

第三帧板端原件：`/var/lib/astra-csi-trial.rearm-20261128/samples/sample-001.csiraw`。Mac 私有原件：`~/Library/Caches/AstraRouter/diagnostics/csi-rearm-20261128/sample-001.csiraw`，目录 0700、文件 0600。双端 SHA256：`e45fb640c585ce5fb0e51c63383d86dc2266f3945a621c9b76f19425f21744c2`。

第三帧与前两帧均为 704 bytes（16-byte 封装 + 272-byte header + 416-byte payload）、2 RX × 1 TX × 52 tone、104/104 复数点非零，rate flags 为 `0xc100`（按固定 IAX 解释 NOHT20）。三个整文件和 payload 的哈希分别全不相同；第三帧与第二帧在相同索引的 104 点全部不同。

[three-window-comparison.json](three-window-comparison.json) 保存完整去标识比对结果；第三帧 [CSV](../../../src/csi-worker/visualization/data/rearm-sample-001-matrix.csv) 和 [解析摘要](../../../src/csi-worker/visualization/data/rearm-sample-001-decode.json) 随可视化源码保存。没有跨窗口校准，不能将数值差异直接解释为运动、距离或某个人的行为。

## 地址角色核对

板端只读查询 wlan 接口地址和当前 station 列表，在内存中与样本 offset 68 的地址字段比较，仅输出角色布尔，不保存或公布地址。随后经 Kali 的已授权 ADB 查询小米 MIX Flip 的 `cmd wifi status`，原始输出仅在内存中匹配，未持久化或公布。

结果见 [source-role-comparison.json](source-role-comparison.json)：三个样本的地址字段一致，均不匹配板卡 wlan 地址，均匹配小米当前 Wi-Fi 地址，并匹配当前已关联站点。小米当前地址也在关联表中。因此这里有**头部来源地址匹配小米手机**的直接证据；不能进一步宣称采到了手机所有流量、具体哪条 ping/HTTPS 报文或帧级关联已经严格证明。

这种匹配还不是 header/chunk 对应某个具体 802.11 数据帧的独立验证；不把“匹配关联站点”升级为“已采到指定手机所有流量”。当前关联状态也不能代替采集时刻的状态。

## 图形

[csi-multi-frame.png](../../../src/csi-worker/visualization/output/csi-multi-frame.png) 现有三条真实行，每条标窗口；独立窗口以虚线分开。两路 RX 同一原始幅度色标，不逐帧归一化，不插值或补帧。下部差值为第三窗口减第二窗口，明示跨窗口比较。

[dashboard.html](../../../src/csi-worker/visualization/output/dashboard.html) 可离线切换原始单帧幅度/相位/IQ与三窗口矩阵对照。横轴固定 IAX 排序证据见 [README](../../../src/csi-worker/visualization/README.md)，不是凭点数假设。没有画连续时间热力图。
