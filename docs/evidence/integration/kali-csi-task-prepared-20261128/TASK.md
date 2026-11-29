# AstraRouter CSI 第一阶段：远端 Pi 自主研究与受限局部编译

日期2026-11-28。由 Kali 现有 Pi Agent 实际研究、修改本目录脚本与补丁、执行允许的构建，Mac 协调者负责传递官方依赖、核查和验收。先完整阅读 reference/PORTING.md。

## 目标与边界
仅评估固定 IAX commit 20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21 的 AP CSI 数据路径，向匹配厂商6.1.99-rk3576-4源码窄移植。先不带CSI构建厂商iwlwifi基线，再逐组移植；未取得匹配源和构建树则以明确阻碍收尾，不拼凑宣称通过。
禁止安装/加载/卸载驱动、make install/modules_install/depmod、改板网络/监管规则/固件/DT/启动配置、重启任何机器、运行IAX setup/remake-csi-iwlwifi/update-firmware。不替换内置cfg80211/mac80211，不执行监控注入或切换AP。禁止运行/修改NPU服务，禁止读取或输出认证/代理密钥。不得终止其他项目。

## 已有输入（须核查，不能直接当匹配证明）
旧任务 /home/howtion/tasks/lubancat-build-env-20261127 已完成应用和DTB验证。build/kernel-6.1仅46MiB稀疏DTS，commit32112b00d20a7b72b59ad21b068c1541da6fc0d2；不是完整构建树，也没有证明与运行-4同源。不得在旧工作树git fetch/sparse修改。
工具链旧任务/build/toolchain约652MiB，aarch64-none-linux-gnu-gcc10.3.1。编译容器只读挂载/opt/toolchain，不改全局PATH。
目标板Debian12，uname6.1.99-rk3576，dpkg image与headers6.1.99-rk3576-4，AX2108086:2725，firmware72.a764baac.0。目标headers/Module.symvers待协调者放入inputs。核查host工具架构、完整配置、源码身份、vermagic和导出符号；旧-4 headers可能含x86工具，板端原生编译不可假设成功。
IAX代码、目标headers、官方源码及依赖必须由Mac下载后转入inputs；禁止本任务直接大文件下载（包含git隐式promisor下载）。必要文件不齐时写REQUESTS.md列精确官方URL/commit、大小估计、SHA(如提供)、用途，结束等待协调者。可有界读取官方小文档定位资料，不自动下载SDK。

## 资源与执行
Pi 384MiB RAM，Swap0；监控32MiB RAM，Swap0；编译Docker896MiB RAM，Swap0，cpuset0,1，CPUQuota2核，pids128，非privileged、networknone。总1312MiB。编译-j1；所有解压/host工具构建/驱动构建均通过 scripts/compile.sh。禁止另开不受限容器或绕过监控。仅一个编译命令同时运行。缺依赖先写REQUESTS.md，不在线apt。
已有Ubuntu22.04基础镜像可复用，但旧容器的依赖在可写层，不能误称新容器已安装。scripts/compile.sh --root只供验证过的离线deb安装，其他编译默认uid1000。不挂Docker socket、家目录或认证文件到容器。
启动前MemAvailable须 >=1.5GiB+本任务完整1312MiB预算；编译前须 >=1.5GiB+896MiB预算。监控每2秒检查，低于1.5GiB立即终止本任务编译容器并阻止新工作；低于1GiB或持续PSI full>=10/严重换页停止本Pi任务。SIGSTOP不释放内存不能代替停止。不要drop_caches或重启。
磁盘当前仅24GiB，先估计源码+两份工作树+依赖+产物，至少留5GiB；第一阶段建议1GiB源码/产物预算，超过须详细估算。不下载完整SDK。

## 交付与停止
每阶段更新STATUS.md。保存ENVIRONMENT.md、SOURCES.md、HANDOFF.md、patches/、scripts/、logs/（完整命令、退出码）、artifacts/（SHA/file/readelf/modinfo/符号核对）。只能声明真实基线或局部模块编译通过，所有产物均未加载、AP/CSI帧/FTM运行未验证。失败区分来源/缺依赖/网络/资源/编译代码不兼容。
缺精确源码/输入、资源不足或完成第一阶段即写明确阻碍/结论并退出；无需持续等待Mac在线。退出自动停止本任务编译容器和监控，保留文件。不要自动重启后恢复。

## 本次恢复补充
Windows独立计划任务提供仅DeepSeek API的CONNECT出口；本Pi unit HTTP(S)_PROXY=127.0.0.1:17898，不能借此下载其他依赖。阅读reference/SOURCE-MATCH.md：官方tag linux-6.1.99-4 commit1eb5e0460564d8092d039e1ea817a7be35900ffd仅候选，不是运行源码精确证明；旧32112b是2026年commit不可误当-4。目标headers中fixdep/modpost已核实x86-64适合Kali，但输入尚需协调者转入。CONFIG_MODVERSIONS未设置、CRC全0不能证明ABI。STATUS原网络阻碍现已做无凭据TLS验证恢复，请由你实际响应/研究后更新；不要认为旧CLI0代表通过。

## 最新范围优先
必须阅读reference/INPUTS-READY.md：R2/R3已到，R1仅partial可供研究，本轮只构建无CSI厂商iwlwifi基线，结束即退出，不继续移植/安装。
