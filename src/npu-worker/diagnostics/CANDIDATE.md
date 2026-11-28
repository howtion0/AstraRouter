# RKLLM 原服务隔离候选（未启动）

2026-11-28：板端 `build.exit=0`、publish log 成功，候选 DLL 已生成。使用现有 .NET SDK 10.0.300；framework-dependent（不是原 AOT），运行时 Microsoft.NETCore.App / AspNetCore.App 10.0.8 已安装。没有下载依赖、没有修改旧源码或覆盖原可执行文件、没有加载第二个模型。

- 根目录：`/var/lib/astra-router/diagnostics/rkllm-template-20261128`（root 私有）。
- backup：source.tar.gz、原 rkllm-chat-server、原 config.json、原 service.txt、SHA256SUMS。
- source：应用本目录 raw-chatml-opt-in.patch 的隔离源码。
- candidate：DLL及依赖、配置（只将模型路径改为原文件绝对路径，仍127.0.0.1:8080、context4096、maxnew192）。
- 候选 DLL SHA256：`7c6c35862576ebc1c25cfc5ebbb359a3783e101758c071bf550297c200d8495b`。
- 原二进制 SHA256：`2cb805f657cc1f055e265bf151497e85292c2d16f3bc8f7202a242d17bb0b6f5`。
- 构建通过systemd-run请求RAM768MiB/Swap0/CPU200%/Tasks64。瞬态单元退出已回收，退出后show的infinity不是运行时实测，不据此声明峰值或cgroup限制已独立验证。

## 候选语义

只有 `ASTRA_RKLLM_RAW_CHATML=1` 时启用：初始化后 `SetChatTemplate("","","")` 禁止native自动加模板；已有formatter提供完整ChatML一次；native role=user；不再每条追加 `/nothink`。默认不开启时行为不变。当前adapter `think:true` 仅绕开旧服务插词，不意味着Qwen2.5开启推理思考模式。

官方1.2.3对应commit `f7df8e5de9b40dc7aaa66194cf14d4895aaf159a`：
- [API头](https://github.com/airockchip/rknn-llm/blob/f7df8e5de9b40dc7aaa66194cf14d4895aaf159a/rkllm-runtime/Linux/librkllm_api/include/rkllm.h)
- [Flask示例](https://github.com/airockchip/rknn-llm/blob/f7df8e5de9b40dc7aaa66194cf14d4895aaf159a/examples/rkllm_server_demo/rkllm_server/flask_server.py)
- [官方仓库模板答复](https://github.com/airockchip/rknn-llm/issues/429)

旧服务直接交完整ChatML给native自动模板，与官方示例直接传消息content不同，但**双模板仍不能解释/证明已修复全部native形状错误**。原项目没有.git，README没有确认到来源URL；不能编造上游commit。

## 协调者执行窗口

先让AstraRuntime的NPU请求保持idle并禁止云消费。记录旧服务active、PID、MemAvailable、日志游标。停止旧模型服务以后确认PID消失和8080无人监听，才可启动候选；全程不能并行两份模型。

```sh
sudo systemctl stop rkllm-chat.service
sudo systemctl is-active rkllm-chat.service
sudo ss -ltnp 'sport = :8080'
# 确认旧模型确实停止后才运行：
sudo systemd-run --unit=astra-rkllm-candidate \
  --property=WorkingDirectory=/var/lib/astra-router/diagnostics/rkllm-template-20261128/candidate \
  --property=MemoryMax=2300M --property=MemorySwapMax=0 \
  --property=CPUQuota=200% --property=TasksMax=128 \
  --setenv=ASTRA_RKLLM_RAW_CHATML=1 --setenv=LD_LIBRARY_PATH=/usr/lib \
  --setenv=DOTNET_PROCESSOR_COUNT=2 --setenv=DOTNET_CLI_TELEMETRY_OPTOUT=1 \
  /usr/bin/dotnet /var/lib/astra-router/diagnostics/rkllm-template-20261128/candidate/rkllm-chat-server.dll
```

候选运行后查询实际cgroup上限、RSS/MemoryCurrent、系统MemAvailable，低于1.5GiB不发新请求。先短健康提示，再普通设备事件，再明确模拟持续网络故障，逐项串行15秒有界测试；同时查原始native日志。任一unknown shape/matmul失败或乱码视为不通过；正常JSON但分类错误仍不通过。通过这些后才接统一worker真实事件和唤醒队列；不得把手工wake充作模型wake。

## 回滚

候选是独立unit，原服务完全未覆盖，所以无需复制二进制：

```sh
sudo systemctl stop astra-rkllm-candidate.service
sudo ss -ltnp 'sport = :8080'
# 确认候选已退出再恢复原服务
sudo systemctl start rkllm-chat.service
sudo systemctl is-active rkllm-chat.service
curl --max-time 5 http://127.0.0.1:8080/api/ps
```

恢复后保留NPU worker idle直到质量问题解决。可恢复原服务不等于恢复后的模型分类已通过。

## 其他已核实事实

原调用KeepHistory=0（官方含义丢弃历史）、n_batch=1、context4096；没有clear_kv_cache调用。现无证据是跨请求累计超context。错误形状包括256,128,160及256,128,128，不应直接归因4096溢出。库确实导出clear/get KV与set_chat_template，但本补丁未新增清cache操作，以减少变量。

模型toolkit version unknown，core2、RK3576、W4A16；无法从受限头部strings确定Base/Instruct。现service runtime1.2.3；板旧demo带1.2.2，可在模板候选失败后做同权重顺序兼容性A/B，不能同时加载。不要覆盖/usr/lib共享库；若测试旧库，只在独立候选unit的LD_LIBRARY_PATH选择其目录并严格回滚。
