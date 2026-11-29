# CSI 第二阶段：最小路径移植，只研究与编译

2026-11-28。本阶段启动须经协调者报告后明确授权。正常 AP 正在使用，不得中断。实际代码修改、构建与错误处理由 Kali Pi 完成，Mac 提供输入并独立验收。

## 保留基线

phases/phase1-baseline/ 已只读归档第一阶段的 TASK、状态、日志、脚本及三个 ko（25MiB）。禁止修改归档、build/src 基线源和 artifacts/ 基线 ko。
基线186个源文件全部匹配下载manifest，无驱动逻辑修改；外部Kbuild需要相对M路径。
厂商候选commit为1eb5e0460564d8092d039e1ea817a7be35900ffd（tag linux-6.1.99-4）。只有完整iwlwifi子树，不是完整内核，也不能证明与运行二进制精确同源。
目标headers为板当前6.1.99-rk3576-4工作副本；CONFIG_MODVERSIONS未启，CRC不能证明ABI。

## 输入与独立工作区

阅读reference/PORTING.md与SOURCE-MATCH.md。reference/INPUTS-READY.md仅为历史基线说明，其“只做基线”范围由本文件替代。
inputs/iax-partial-20d21a7.tar.gz及manifest仅含23个关键文件，固定IAX commit20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21。可用于差异研究，不冒充完整源码，不运行其脚本。
由Pi通过scripts/compile-phase2.sh创建干净build/csi-src/、build/csi-headers/、build/iax-reference/；从原始包解出，不带入基线.o/.ko，不改inputs原包。
缺必要文件时先保存已有研究，REQUESTS.md列仓库、固定完整commit SHA、相对路径、raw URL、用途及可知blob SHA/大小；未知值明确未知。Mac补齐，不自行fetch或下载SDK。

## 最小路径与限制

真实链路：固件能力/通知和命令定义 → 有界配置 → CSI header/chunk接收重组 → vendor订阅/事件 → 重启/接口退出清理。逐组生成小补丁，不替换整套backports或内置cfg80211/mac80211。

1. stock vendor-cmd.o由CONFIG_IWLMEI门控，目标未启。设计CSI独立的窄构建条件或独立文件，禁止为了CSI启用MEI或引入MEI依赖。记录宏、Kbuild条件与关闭时行为，不静默改headers配置。
2. 保留LAR、监管域、合法频道/功率、正常AP关联与转发。明确排除IAX恒false的LAR改动、monitor注入/调速及无关修改，不删除保护来消除编译错误。
3. capability90/91必须来自固件真实宣告；命令/通知版本必须符合核实协议。未知/不支持时拒绝开启并返回明确错误，默认CSI关闭。禁止硬编码支持、伪造样本、把空事件当采集成功。没有加载，本板能力仍属运行未验证。
4. payload最小长度、chunk索引/顺序/总长/累加溢出均须检查；限制缓冲数、总大小和过期时间；错误、取消、固件重启、接口关闭均释放。审查锁、RX上下文、GFP分配和有界队列。
5. ARM64未对齐访问使用安全读取方式并处理字节序，禁止裸强转未对齐指针解引用。偏移/下标检查在访问前完成。
6. 不以“最近MAC”共享变量冒充同报文关联。若协议无可靠关联ID，舍弃或显式unknown该元数据并记录限制，不能伪造可靠设备身份。
7. 不触碰FTM实现、路由、NPU、其他Agent运行设置和板AP。只构建CSI候选模块。

## 构建与验收

所有解包/构建经scripts/compile-phase2.sh。验证后的相对路径入口示例：

    make -C /task/build/csi-headers/linux-headers-6.1.99-rk3576 M=../../csi-src/drivers/net/wireless/intel/iwlwifi ARCH=arm64 CROSS_COMPILE=/opt/toolchain/bin/aarch64-none-linux-gnu- -j1 modules

按实际目录核实。不得整套覆盖CPTCFG backports Makefile，不用关闭-Werror掩盖类型问题，不stub掉CSI路径后宣称实现。

- PATCH-PLAN.md：原始/IAX/新增文件、来源、必需性、排除项。
- patches/phase2/*.patch与DIFF-REVIEW.md：可从干净基线apply，diff --check，未改186源文件逐项哈希一致；头文件、Makefile变化均入diff。
- 完整构建命令、退出码、原始日志、工具链版本、原始与工作config/Module.symvers哈希。干净重编，不能复用基线ko改名冒充。
- artifacts/phase2/：候选ko、SHA256、file/readelf ARM64、modinfo vermagic/depends；undefined符号与目标和本组exports差集；确认无新增MEI依赖、无cfg80211/mac80211产物。
- SAFETY-REVIEW.md：cap/版本/边界/内存/锁/对齐/关联逐项对应代码。可独立测试的解析辅助函数需有必要的畸形长度/索引检查；测试不能冒充真实固件数据。
- STATUS/HANDOFF区分已研究、编译通过、缺文件、协议不明、运行未验证。未加载不能声称AP+CSI可用或性能稳定。

## 禁止与停止

不安装/加载/卸载驱动，不make install/modules_install/depmod，不执行上游setup/remake-csi-iwlwifi/update-firmware，不改变网络/AP/监管/固件/DT/启动，不重启，不替换内置无线栈，无板端写入。
协议不明、必要文件缺失或API无法窄兼容时列最小缺项、保存已有补丁后退出；不无限猜测重试。编译通过且完成静态验收后退出，后续加载测试由协调者另行安排。

## 资源与出口

沿用Pi384MiB、监控32MiB、编译896MiB，Swap均0；编译-j1、硬cpuset0,1、CPUQuota200%。Pi/监控只有quota+affinity，无user cpuset委派，不冒称硬限制。
总1312MiB。保留1.5GiB余量，预检和持续监控不变，压力停止本任务重型进程，不清缓存/重启/杀其他项目。当前磁盘24GiB，先估算新增工作树/产物，至少留5GiB。
仅复用Windows持久API专用出口，不改全局代理。来源文件由Mac转入。
