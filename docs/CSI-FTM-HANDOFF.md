# 新会话研究 Prompt：AstraRouter 的 AX210 CSI / FTM 可行性

请作为 Linux 无线驱动与 Wi-Fi sensing 工程师，针对以下真实板端条件研究可行性。请以官方/项目源码为依据，给出具体 commit、支持矩阵、移植改动与验证步骤；区分“上游声称支持”“代码可编译”“此板实测通过”。本会话先研究，不自动修改驱动、固件、启动分区或重启板子，也不要与正在开发的主会话同时修改项目。

## 产品与硬件
- 项目 AstraRouter；LubanCat-3 / Rockchip RK3576，ARM64。实际系统可见 RAM 3988672 KiB，约 3.80 GiB，即4GB板；不是此前口头说的8GB。
- 用途：家庭软路由/AP持续稳定上网，同时低频CSI感知、FTM测距；本地小模型24小时待命、必要时唤醒DeepSeek大模型。
- 只有一个计划中的 mini-PCIe AX210；尚未安装，PCIe尚无设备枚举，iw dev无无线接口。需核对购买模块桥接/转接方式、电气接口、供电及蓝牙USB接线；不能把支持AX210型号当成本板已可用。
- 我希望同一张卡持续作AP，同信道尽量被动提取CSI，少量FTM不明显影响上网；不希望AP与monitor不断切换导致断网。请判断单卡是否真实可行，明确吞吐、延迟、客户端兼容性代价及不成立条件。

## 实测系统（2026-11-28 00:31 UTC+08）
- Debian GNU/Linux 12 bookworm；镜像BUILD_INFO root@dev120.embedfire.local Thu Aug14 08:53:43 CST2025。
- uname -r = 6.1.99-rk3576；设备树model = EmbedFire LubanCat-3。
- 当前无桌面服务：display-manager inactive，但default target=graphical.target，所以只能说当前无头运行，不能确定镜像当初就是Lite版。
- CONFIG_CFG80211=y、CONFIG_MAC80211=y（内建）；CONFIG_IWLWIFI=m、CONFIG_IWLMVM=m。
- CONFIG_CFG80211_DEBUGFS、CONFIG_MAC80211_DEBUGFS、CONFIG_IWLWIFI_DEBUG未开启；CONFIG_IWLWIFI_DEVICE_TRACING=y。
- /usr/src/linux-headers-6.1.99-rk3576存在，Module.symvers存在；但不因此假定第三方驱动ABI一定兼容。
- # CONFIG_WIREGUARD is not set，wg尚未安装；这只是另一个网络模块的已知内核缺口。
- root eMMC115G，20G已用，90G可用。

## 内存基线与预算
- 最新MemAvailable=2595344 KiB，约2.48GiB；无Swap。
- Slab148292KiB，SUnreclaim50428KiB，Percpu2848KiB；这是鲁班猫当前数据，不要混入Kali以前的异常。
- 既有rkllm-chat.service PID1074持续运行，加载Qwen2.5-1.5B-rk3576-w4a16。RSS约1.17GiB，cgroup MemoryCurrent当时约1.39GiB；cgroup还含缓存且波动，不能与RSS相加。
- 模型服务HTTP仅localhost:8080，RKLLM runtime1.2.3，rknpu0.9.8；推理已有返回文本，但完整skills决策请求曾15s超时，不能称决策链稳定。
- 当前正在把所有TypeScript组件合并为一个Node进程＋worker_threads，统一进程预算计划MemoryHigh192MiB / MemoryMax320MiB。后续统一宿主已实测三个常驻线程RSS约93MiB，瞬时云线程峰值尚未完成有效调用实测。
- 如果新增统一进程额外用约150–320MiB，粗估剩余MemAvailable约2.1–2.3GiB，尚未计入真实AP/CSI/FTM负载和推理峰值，不是保证值。至少保留1–1.5GiB余量，CSI先限速、固定环形缓冲，避免无限数据入内存。
- 不重复加载七个模型；其余模型在磁盘只是文件，不等于同时驻留RAM。

## 已有CSI候选与未知项
1. IAX官方项目 https://github.com/fflq/iax ：README列出AX200/201/210/211，STA/AP/Monitor/Injector模式；当前AX CSI基线Linux5.15.x。我们的6.1.99 vendor kernel不能直接视为兼容。请审查它改动的iwlwifi/iwlmvm/mac80211/cfg80211及固件，判断移植6.1成本；cfg80211/mac80211内建是否阻碍外部替换？避免直接运行安装脚本。
2. FeitCSI官方项目 https://github.com/KuskoSoft/FeitCSI ，文档 https://feitcsi.kuskosoft.com ：支持AX200/AX210 CSI，声称可ARM；请从启动和接口管理源码核实是否删除原接口、强制monitor，能否与AP同卡并存。工具支持ARM不等于适配RK3576厂商内核。
3. FTM请单独研究：AX210作为initiator/responder各需要什么驱动/固件/配置？普通手机、笔记本是否实际支持对应角色？已连接AP不等于支持FTM；CSI也不自动提供距离/身份。
4. 请比较保留6.1厂商内核移植IAX、FeitCSI、第二张独立无线网卡三条路线。不要为无线功能随意降级整板内核而破坏RKNN/RKLLM、PCIe与电源管理。

## 请输出
- AP＋CSI＋FTM并行支持矩阵，注明硬件/内核/驱动/固件前提与证据链接。
- 最推荐最小PoC：先PCIe枚举→普通STA/AP稳定性→低频CSI→FTM，阶段失败就保留证据停止。
- 实测指标：iperf3吞吐/重传、ping p95/p99、掉线次数、CSI丢帧率、FTM成功率/测距误差、CPU/RSS/内核内存、温度；与同信道同流量无CSI基线比较。
- 具体需要的内核补丁、配置、固件版本和回滚方式；不能确认的写待验证。
- 优先不改板的研究和可独立编译检查；没有安装AX210之前不要宣称采集或测距通过。

项目本地 /Users/howtion/AstraRouter，CSI/FTM代码未来统一放src/csi-worker。当前新会话不要提交或修改主会话正在开发的其他模块。
