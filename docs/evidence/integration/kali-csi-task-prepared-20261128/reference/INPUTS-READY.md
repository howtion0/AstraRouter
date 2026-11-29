# 输入已到：仅无CSI厂商iwlwifi基线构建

协调者2026-11-28补记。第一轮研究完成，网络出口可用，以下inputs已传入：
- linux-headers-6.1.99-rk3576-4.tar，53,688,320bytes，SHA256 fe80172d2563f5b6cb6cf207ce2a266efcc78b79e87b56dd2a161fd8f2593868。来自当前板/usr/src，tar保持权限/符号链接未解引用；板/Mac/Kali哈希一致。解包到本任务工作副本，保留原包；不要解包到/usr/src全局。
- kernel-iwlwifi-1eb5e0460564d8092d039e1ea817a7be35900ffd.tar.gz，973987bytes，SHA256 f40c9f95d0b7bd66cf74f37d61ec45a326010249fb80a2b6ebc6f656728ffea0。186/186文件3,986,278bytes完整iwlwifi子树；包内manifest.json+upstream-tree.json，逐文件Gitblob SHA1/size验证。不是完整kernel；-4官方tag仍不是运行源码精确证明。
- iax-partial-20d21a7.tar.gz，SHA2569426ef0a82359bd169d119134ade95938e64fafc9064ce05eb27cfec66b1ce52；及iax-partial-source-manifest.json。只有23关键文件，只供研究；不能称完整IAX。当前先做厂商基线，不因缺完整IAX阻挡无CSI基线。

## 允许范围本轮收窄
现在仅校验/解包已有输入，构建不加CSI改动的厂商iwlwifi基线。基线结果通过或明确依赖/源码阻碍后保存文档/日志/退出码并退出，不继续CSI补丁移植、不安装驱动、不改变AP。需要额外文件精确列REQUESTS。

所有解包/编译仍通过scripts/compile.sh有界Docker，由Pi自主执行并处理错误。首次构建前核查必要Makefile和目标headers本身真实支持外部构建；文件不存在不能假报源码问题。

编译镜像现为sha256:3c48d13c630ffa42fe283d05b7a4cda5f5abbf016e421aaac8db579ebcda5885，从本项目已停止的lubancat-build-20261127 commit快照复用其依赖，不含/task挂载内容。原容器保持exited。RW层437,921,938bytes；预计本次复用层不到1GiB，当前磁盘仍24GiB可用。不要假设所有工具安装完整，按实际command-v/运行错误检查，缺依赖用REQUESTS。
编译容器已创建并短时sleep验证限额后停止：memory.max939524096，memory.swap.max0，cpu.max200000100000，cpuset.cpus.effective0-1。日志logs/container-limits-precompile.log。-j1；每次compile.sh会重新验证资源门禁和monitor。无特权、无网络、工具链只读。严禁通过其他未限额容器执行构建。

板当前config SHA2c5e9f5cc02fcdc8333b5875290ec706ea79254caaa8b94dddd08c41b83956cf，Module.symvers SHAa2345fd42030de0f024a6caa4ec2148ed211e5510ac7047200206b416594b78a。fixdep/modpost为x86-64 ELF动态可执行（ld-linux-x86-64.so.2），目标是ARM64，请区分host工具和产物架构。Kali已有aarch64-none-linux-gnu GCC10.3.1。
