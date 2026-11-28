# NPU 真实推理联调：尚未通过分类验收

2026-11-28，在既有 Qwen2.5-1.5B RK3576 服务上串行诊断；未启动第二个模型、未停旧模型服务、未调用计费云模型。测试输入为明确模拟状态，不代表真实家庭网络故障。

| 请求 | 耗时 | 实际结果 |
|---|---:|---|
| think:true 简单 healthy | 1.810s | ignore / healthy 合法 JSON |
| 同提示模拟持续网络故障 | 1.656s | 错误回答 ignore / healthy |
| 真实 Pi SDK + 完整 skills + 模拟故障 | 10.967s | ambiguous_decision，未产生合法决策 |
| 单消息中文单词分类 | 3.636s | 无关文本 |
| 正常/新设备 few-shot 后模拟故障 | 6.510s | 无关文本 |

各 JSON 原始证据同目录 `npu-*-diag.json`、`npu-pi-sdk-wake.json`。一次 healthy 正确不能替代任务分类可靠性，更不能声称完整 NPU→大模型闭环通过。

源码只读定位：既有 `/root/rkllm-chat/src/ChatPromptFormatter.cs` 在 `think:false` 时每条消息追加 ` /nothink`；`ChatInferenceService.cs` 将完整 ChatML 传给 native `Run(prompt,"system",enableThinking)`，程序未调用已实现的 `SetChatTemplate`。前者已在本项目 adapter 以 think:true 绕开；后者是否双模板、是否 base/Instruct 或转换版本不匹配仍待确认，不能写成已证实根因。

本项目变更：NPU adapter 使用 think:true（只是避免这个服务注入控制词；Pi thinkingLevel仍off）；收到唯一合法决策JSON就取消响应流，仍保留15秒/1200字符/64KiB边界。现有服务源码有 CancellationToken→native Abort 回调，但这不是已测量的内存释放保证。mock测试只验 SDK 和 SSE 适配、边界，不代替模型实测。

结论：进程、SDK、HTTP与兜底链路可用，当前已加载权重/服务组合未通过可靠决策验收，必须保留失败状态。继续处理需要检修原服务模板或在资源预算内切换已验证的 Instruct 转换权重；本轮遵守不重启旧服务/不加载第二模型的限制，未实施这些操作。

## 隔离候选实际验证补充

已构建并顺序运行 raw-chatml-opt-in 候选，首例healthy在8.158秒返回无关文本并失败；后续record/wake未执行。候选native日志仍有unknown shape (192,128,96)与matmul失败，说明仅修模板没有解决底层异常。候选已停止、原服务已恢复并确认/api/ps可用。结果文件 `rkllm-candidate-results.jsonl`、原始日志 `rkllm-candidate-native.log`、退出状态 `rkllm-candidate.exit=1`。

本次guard实现暴露缺陷：journalctl不接受传入的ISO带时区时间，native错误监控没有有效工作；首次分类失败仍触发回滚，期间可用内存约2.5GiB。已改为@epoch并检查journalctl退出码，读取失败即停止候选。不能把本次测试写成native guard已验收。未来driver必须先验证日志查询再停止原服务。

## 原生 demo / RKLLM 1.2.2 顺序对照

同一Qwen权重，现有llm_demo + 配套1.2.2库，max_new_tokens64、context512，仅问法国首都。无新增模型副本；旧服务停止后才运行；执行完原服务已恢复为PID2692408且/api/ps200。原生日志没有unknown shape/matmul错误，退出0，总耗时11.671秒含初始化，最小MemAvailable2680464KiB。

模型回复主答案包含Paris，但又附带不可信的海岸距离，并复述“Answer brieflly.”；这证明一条原生生成通路有输出，不证明模型质量、结构化分类或wake成功。driver的simple_chat_pass仅检查输出包含Paris，因此这是较弱的通路指标，不是业务验收；TinyLlama未继续运行。证据：native-122-qwen.log、native-122-results.jsonl、native-122.exit。

本次日志guard的@epoch查询预检正常，逐次查询退出码检查生效。native运行时日志写Enabled cpus [4,5,6,7]，表示其可能覆盖systemd初始CPUAffinity=0-1；本次有效CPU总量限制为CPUQuota200%，不能据unit初始属性宣称所有计算实际局限0/1两核。

对照仍同时改变了封装、runtime、context/output参数，不能单凭本次认定1.2.3就是根因。后续需逐项固定变量，再验证ignore/record/wake；目前仍不允许将NPU分类写为已通过。

## 最终分类轮：Qwen 与 TinyLlama 均失败，停止模型诊断

在native1.2.2、64输出、512上下文下，串行尝试同Qwen与最小TinyLlama，各自首个healthy分类提示即发生native shape错误；stdout监控直接识别并结束该模型，没有完成任何合法分类结果。因此各自cases=[]，record/wake没有发送，更没有计费云请求。原服务已自动恢复PID2707063，/api/ps200，系统可用内存2479MiB。

Qwen错误shape为192,128,96；TinyLlama为192,64,96，并伴matmul失败。两者均按原模型内置模板输入纯文本，没有人为套Qwen ChatML。原生运行日志仍显示toolkit unknown、RK3576、2 NPU cores、W4A16。具体转换版本与来源尚未核实。

本轮实际硬限制证据：cpuset.cpus.effective=4-5，cpu.max="200000 100000"，memory.max=1887436800，memory.swap.max=0；native所有实查线程Cpus_allowed_list均4-5。库仍试图pin到4/5/6/7，部分出现set affinity failed；硬cpuset阻止其越界。shape错误在先前不限该cpuset的候选中也出现，不能简单归因CPU限制。

证据为native-classify-qwen.json、native-classify-tiny.json、两份raw.log、driver.jsonl、exit=1。原服务的HTTP可用只代表服务恢复，不代表其模型质量通过。诊断到此停止：业务端保留规则/记录兜底、小模型自动决策仍为未验收，不能把手工队列或DeepSeek成功替代NPU决策闭环。
