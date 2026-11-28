# 状态：网络阻碍，未开始研究/编译

2026-11-28 13:17:30+08:00 启动 Kali Pi；Pi wrapper PID266058，monitor PID266046。Pi真实请求返回 ECONNRESET（TLS建立前连接断开），没有正常assistant内容、没有工具执行。本次 CLI exit0 不是任务通过。13:17:46退出并自动停止监控，编译容器没有创建。

实际已查询限额：Pi memory.max402653184、swap.max0、cpu.max200000100000、affinity0-1；monitor memory.max33554432、swap.max0、cpu.max10000100000。编译896MiB/Swap0/cpuset0,1仍仅为脚本配置，未运行不能声明生效。

已真实关闭SSH后重新连接；重连时任务已因API错误退出，不能声称同PID断线后继续推进成功。日志从启动到60007bytes及monitor640bytes只证明发生了调用尝试与监控，不证明模型研究成功。

13:19 无凭据HTTPS检查：api.deepseek.com DNS解析198.18.0.4，curl8秒超时上限但立即TLS unexpected EOF；与Pi ECONNRESET一致。该地址处于fake-IP常用段，是否Clash实际接管/出口异常需由网络协调者核查，不能仅凭此断言原因。进程未设置HTTP_PROXY/HTTPS_PROXY/ALL_PROXY；未改系统网络/代理。

下一步：由协调者修复不依赖Mac在线的持久出口；之后使用本目录 scripts/start.sh resume，重新验证API正常响应和断线推进。没有下载源码、编译、安装驱动或改变板AP。

安全入口核查：未发现自定义models.json；安装包 providers/deepseek.js 默认API主机 api.deepseek.com、443，属DeepSeek官方API域名；未输出URL query或凭据。
