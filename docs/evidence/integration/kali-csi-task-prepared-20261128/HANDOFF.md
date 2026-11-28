# 预备交接：尚未启动

目录 /home/howtion/tasks/astrarouter-csi-20261128
Pi unit astrarouter-csi-20261128.service；监控 astrarouter-csi-20261128-monitor.service；隔离构建容器 astrarouter-csi-build-20261128（第一次实际compile才创建）。

启动 `bash scripts/start.sh new`；恢复 `bash scripts/start.sh resume`（读取独立会话）；查看 `bash scripts/status.sh` 和 `tail -f logs/agent.jsonl logs/monitor.log`；停止 `bash scripts/stop.sh`。命令先cd任务目录。

启动脚本使用systemd用户瞬态服务，Linger=yes已只读验证。执行中SSH断开可继续；本轮只准备，尚未做启动或断线推进验证，不承诺重启恢复。真正启动后须检查同MainPID、日志增长/新产物，不能仅看unit存在。

RAM上限分别Pi384MiB、监控32MiB、编译896MiB；Swap均0。构建docker memory-swap=896m代表RAM+swap总上限同RAM值，即swap0，需运行后查询memory.swap.max确认。Pi+监控CPUQuota及CPUAffinity；user cgroup未委派cpuset，不能称这两者拥有硬cpuset限制。重型编译Docker cpuset0,1+cpus2必须查询cpuset.cpus.effective，make -j1。

Pi BindsTo监控，监控退出时Pi停止，ExecStopPost清理编译容器。所有服务/容器都只影响本任务固定名。preflight要求启动前至少2848MiB可用（1536+1312），编译前至少2432MiB可用（1536+896），磁盘至少5GiB。监控每2秒采样，低于1.5GiB即终止本任务编译并设置阻碍；恢复连续30秒后解除；严重条件停止Pi。采样有延迟，不能宣称可数学保证其他进程突发内存下绝不越阈值。

日志 logs/agent.jsonl、agent.stderr.log、launcher.log、agent.exit、monitor.log、monitor.stderr.log、build.log、build-commands.log、build-exit.log、resource-limits.log。未包含凭据。
