# 统一 TypeScript 运行时

入口 `src/controller/main.ts`。systemd只启动一个Node进程：Router/NPU/组网状态是Worker线程；DeepSeek任务临时创建Agent线程，结果落盘后退出。所有线程共用依赖安装目录，但各自有V8堆；线程并非安全隔离。

## 板端当前安装

- 源码：`/home/cat/AstraRouter`，Node24.22.3：`/home/cat/.local/opt/node-v24.22.3-linux-arm64/bin/node`。
- 原始lnxrouter：`/opt/astra-router/vendor/lnxrouter`，自己的Router资源在`/opt/astra-router`，需要与源码同步。
- 服务：`astra-runtime.service`；旧的独立`astra-router.service`已停用，防止多个Node/端口冲突。
- 状态：`/var/lib/astra-router/runtime/runtime.json`；事件输入：同目录`npu/environment.json`，格式`{"kind":"network-observation","summary":"简短观测"}`。没有事件时每分钟只检查文件和资源，不持续推理。
- 管理端口：loopback18001，管理员随机密码在`/var/lib/astra-router/admin.secret`，不要提交它。
- 凭据：板端`/home/cat/.config/astra-router/deepseek.env`，0600；仅Agent线程读取。源码、线程IPC与日志均无密钥。

## 启动与查看

```sh
# 先在Mac取得依赖及原始lnxrouter，再传板；请阅读scripts/router-install.sh
# npm cache同步后，板端离线安装
npm ci --offline --ignore-scripts --no-audit --no-fund --cache .npm-cache
bash scripts/runtime-install.sh
sudo systemctl status astra-runtime.service
sudo journalctl -u astra-runtime.service -n 30 --no-pager
sudo cat /var/lib/astra-router/runtime/runtime.json
sudo systemctl show astra-runtime.service -p MainPID -p MemoryCurrent -p MemoryMax -p MemorySwapMax
sudo systemctl stop astra-runtime.service
sudo systemctl start astra-runtime.service
```

Mac本地访问：`ssh -N -L 18001:127.0.0.1:18001 astra-board`，浏览器打开http://127.0.0.1:18001。服务已enable，但整机重启恢复未实测。首次准备上游脚本时standalone router-install会启动诊断服务；runtime-install将其关闭。

## 限制与失败行为

统一cgroup MemoryHigh192MiB、MemoryMax320MiB、MemorySwapMax0；CPUAffinity=0 1限制最多两个逻辑核。生产服务实际具有cpu.max；CPUQuota=200%限制总CPU时间为两个逻辑核的额度。此前临时测试未暴露cpu.max，不能泛化为内核不支持；Router堆24MiB、NPU64MiB、Agent64MiB只是V8堆限制，不等于线程总RAM上限。原生RKLLM服务独立存在，不在这320MiB内。路由wrapper的原生子进程在统一unit内。

MemAvailable不足1.5GiB或可用PSI报告压力时，不启动新模型任务；板内核未提供PSI时明确缺失，继续用内存门槛。NPU同事件失败指数退避到15分钟。SDK单轮无工具、上下文不累积。大模型每天最多6次，间隔10分钟；生产端额外15分钟冷却。默认部署unit开启两个升级开关，但只有实际事件产生wake才会消费；需要禁用可将ASTRA_ALLOW_CLOUD/ASTRA_NPU_WAKE改false再重启。

队列：wake/pending → processing → results。只接收有界、未过期请求，调用前保存预算；崩溃留下的processing不会自动重试，避免重复付费。结果最多64份。Router失败会重启整个unit清理原生子进程；其他常驻线程最多重试3次。

当前服务因网络管理需求以root运行；无模型Shell工具，但所有Worker共享同一Unix身份，不提供模块间权限隔离。不要将不可信第三方扩展放入该宿主。未来增加任意工具前需单独设计受限原生执行边界。

## 已知结果

2026-11-28初始统一宿主Router+NPU线程RSS约82MiB，可用内存约2.43GiB。统一Agent线程真实请求遇到DeepSeek连接超时，失败已记录；较早独立Pi SDK板测HTTP200/ASTRA_OK通过。这两项不能混为统一调用已通过。完整决策、24小时运行、整机重启和无线转发尚待实测。

## 本次最终集成记录

Router、NPU、WireGuard状态三线程共用一个PID，23项板端测试通过；三常驻线程RSS约93MiB。WireGuard线程已启动不代表VPN可用：状态分别报告kernelSupport=disabled、ready=false、deployed=false。

板原DNS8.8.8.8和114.114.114.114在本次测试超时。独立service drop-in `lab-dns.conf`将runtime/resolv.conf只读挂入该unit的/etc/resolv.conf，使用Kali10.42.76.1；没有改板全局resolv.conf。解析已恢复但HTTPS连接仍超时，不能称云端已修复。此drop-in仅适合当前Kali直连实验环境，换网络请移除它并daemon-reload/restart。源码示例在src/controller/deploy/lab-dns.conf.example。

同一实验环境还有可选的 Windows SSH 反向 TLS 转发 drop-in `lab-tls-forward.conf`，只设置 `ASTRA_DEEPSEEK_TLS_FORWARD_PORT=18443` 并清除代理变量。示例在 [lab-tls-forward.conf.example](../src/controller/deploy/lab-tls-forward.conf.example)；必须先独立验证 `127.0.0.1:18443` 的 SNI/证书/HTTP 链路，普通部署不要安装。

原始证据位于docs/evidence/runtime。失联后服务继续存在、日志更新已检查；无机器重启测试、无24小时持续性结论。

WireGuard更新：同一Node内的tunnel线程管理一个wireguard-go原生子进程，也在统一cgroup/CPU亲和性范围内；读取私有backend.json并将状态推回主线程。Windows模拟云端握手、Mac经WindowsSSH中继访问板UI已通过，参见docs/tunnel.md及docs/windows-hub.md。
