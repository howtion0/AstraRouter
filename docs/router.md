# Router 独立模块

TypeScript + Node HTTP + 静态网页；不依赖 Pi SDK、不加载模型、不使用虚拟机。独立安装脚本 `scripts/router-install.sh` 在 RK3576 编译和测试。正式运行由统一 controller 的 Worker 启动，监听板端 `127.0.0.1:18001`。`astra-router.service` 仅作独立诊断，集成后停用。

## 访问

Mac：`ssh -N -L 18001:127.0.0.1:18001 astra-board`，然后打开 `http://127.0.0.1:18001`。
管理密码在板端 `/var/lib/astra-router/admin.secret`（root 0600），通过 `ssh astra-board 'sudo cat /var/lib/astra-router/admin.secret'` 私下读取。不得提交凭据到 Git。登录后 HttpOnly/SameSite cookie；修改接口校验 CSRF 和 Origin；请求体限8KiB。

## 实现与边界

* 上游代码保持原样，仓库只在 `src/router/UPSTREAM.md` 链接 garywill/linux-router 与固定 commit/哈希。板端 `/opt/astra-router/vendor/lnxrouter` 安装未经修改的原件。
* 自有 `deploy/run-router.sh` 读取私有密码到非导出 shell 变量，再 source 固定上游原件；不把热点密码放入进程参数。统一服务必须将 root0700 的 `/var/lib/astra-router/shm` 私有绑定到 `/dev/shm`，避免上游生成配置被其他本地用户读取。
* `deploy/bin/iptables` 与 `ip6tables`：本项目专用 legacy 路径。板端内核未支持 nft 后端；不改系统 alternatives。
* 只管理配置的独立无线 LAN，不允许 LAN=WAN，不接管已有默认路由接口；检查热点网段冲突。
* 热点开启后，有线上游有链路和默认路由时启动 NAT；否则使用 `lnxrouter -n` 保留离线 AP。这个状态不等于互联网可达。
* 首次默认未启用，管理员设置热点密码后保存并点击应用。配置保存与应用分开；停止操作持久化关闭开机启动。
* DHCP 固定 `/24` 内 `.10–.250`；仅支持2.4GHz、WPA2、有线WAN+独立无线AP。透明代理及无线WAN配网尚未实现，不伪装成可用功能。
* 手机自动弹窗/captive portal尚未实现；当前面板只监听loopback，通过SSH隧道访问。装好AX210后需补充受限LAN监听及手机配网验收。
* 没有无线硬件时返回“未就绪”，不会制造测试数据或修改eth0。

## 服务与内存

`sudo systemctl status astra-router`；`sudo journalctl -u astra-router`；停止用 `sudo systemctl stop astra-router`。
独立诊断服务异常重启，频率限制5次/120秒。其 MemoryHigh=50MiB、MemoryMax=96MiB、SwapMax=0、CPUQuota=50%；这些不是统一多 Worker 服务的整机预算。50MiB是测量目标，不是整套负载已验证的上限；内核连接跟踪等还需另计。原有RKLLM不受本服务管理。

## 验收

状态见父任务生成的板端验收记录。编译、测试、HTTP访问与空载内存可在无网卡时验证；无线AP、无线DHCP、NAT数据转发、手机配网必须分别实测，不能根据网页可访问宣称通过。

2026-11-28 板端本轮结果：TypeScript 编译成功、5 项测试成功；真实 HTTP 测试覆盖健康、登录、未登录拒绝、CSRF/Origin 拒绝、配置保存、无线硬件缺失拒启动和持久化停止。原始记录位于 `src/router/evidence/`。独立诊断采样 RSS 53.8–58.7 MiB、末次 PSS 51.8 MiB，末次 cgroup MemoryCurrent 18.3 MiB，Swap 0；大量 Node 可执行映射页使两种口径不同，不能拿较小值宣称进程只占18 MiB。50 MiB目标未达到；无线后台尚未启动，后续需测整套 AP 负载。服务重启及断开 SSH 后重新查询均通过，尚未测试整机重启恢复。

统一宿主启动 `new Worker(router/dist/server.js)`，设置 `ASTRA_ROUTER_ROOT=/opt/astra-router`（或包含 web/deploy/vendor 的受控目录）。模块发出 `{type:"ready",worker:"router",port:18001}`，接收 `{type:"shutdown"}` 后清理后台退出线程。需 root 管理 AP 和防火墙；不要因启用 `ProtectKernelTunables` 而阻断自身 sysctl，现阶段只操作独立 LAN。

### RK3576 官方内核的防火墙兼容

2026-11-28 实板发现 `CONFIG_NETFILTER_XT_MATCH_COMMENT`、`CONFIG_IP_NF_TARGET_REJECT` 未启用，`iptables-nft` 返回 Protocol not supported。现使用项目自己的 `deploy/bin/iptables` 调用系统 `iptables-legacy`：仅把本任务 LAN 参数范围内的精确 `-j REJECT` 转换为 `-j DROP`，插入和删除规则对称转换；其他参数原样保留。没有接口作用域或附带 `--reject-with` 时拒绝适配。DROP 保留禁止转发的效果，但丢包时没有 REJECT 的主动错误响应，客户端可能等待超时。

`deploy/run-router.sh` 通过上游原生变量 `NETFILTER_XT_MATCH_COMMENT=0` 不添加缺失的 comment match。上游 lnxrouter 文件保持原始 SHA256，不修改全局 iptables alternatives，不修改系统默认防火墙策略。相应 3 个参数与清理对称测试已在板端通过。

后端输出写入 `/var/lib/astra-router/backend-diagnostic.log`，每次启动新建，限制 64 KiB 并隐藏配置中的密码。该路径属于 root 私有状态目录，不通过 API 返回。AP、DNS 和 DHCP 真实测试参见 `docs/evidence/wifi/`；不要将 API 的 `routed-ap` 状态解读为手机互联网已经通过，它仅说明 AP 后端及路由模式已启动。
