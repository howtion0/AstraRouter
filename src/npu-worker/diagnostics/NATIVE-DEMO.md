# 下一步原生 demo 对照（仅准备，未运行模型）

板上已有 `/home/cat/rkllm/demo_Linux_aarch64/llm_demo`：ARM64 ELF、31680字节，SHA256 `01c89efd369f2fbf02febe2ba133528d096cb2261ac52819bf138766010c427f`。无参数运行只打印usage后退出，不加载模型；实测参数为 `model_path max_new_tokens max_context_len`。动态依赖librkllmrt.so；同目录lib库strings显示1.2.2，SHA256 `39d01912e67027de32c527be04684bf813e2a49c2d09ab8f6bcf47b34a43789d`。

未找到该二进制对应本地源码/commit，因此只能说与官方demo接口和导入符号一致，不能声称字节级来源已经认证。官方release-v1.2.2源码：[llm_demo.cpp](https://github.com/airockchip/rknn-llm/blob/04b51a3c10bf4416f3815b630a35fc35e20a38d1/examples/rkllm_api_demo/deploy/src/llm_demo.cpp)。其role=user，keep_history=0，默认使用模型内置模板，不手工加ChatML；支持独立一行`clear`和`exit`。本地符号包含createDefaultParam、clear_kv_cache、run；没有导入set_chat_template。

## 建议顺序

首先保持同一个Qwen权重，仅绕过C#并使用配套1.2.2库。停止旧服务确认PID退出后，在持久受限driver中启动一次：

```sh
LD_LIBRARY_PATH=/home/cat/rkllm/demo_Linux_aarch64/lib \
  /home/cat/rkllm/demo_Linux_aarch64/llm_demo \
  /home/cat/rkllm-models/Qwen2.5-1.5B-rk3576-w4a16.rkllm 64 512
```

stdin输入一行纯文本分类问题，然后`exit`；不再人为套外层ChatML。子进程/整个driver都必须有timeout，stdin EOF可能使该demo循环空输入，所以务必显式exit并有超时兜底。监控stdout/stderr中的unknown shape/matmul而不是仅依赖HTTP状态。64最大输出、512上下文是控制变量选择，不代表已证明旧模型该context有效。

若Qwen失败，结束并确认进程退出后才考虑最小TinyLlama700987756字节，同方式用其内置模板。上游TinyLlama Chat模板采用`<|system|>`、`<|user|>`、`<|assistant|>`及`</s>`，不应套Qwen的im_start/im_end。转换文件究竟是否包含正确模板仍需实测核实：[官方模型卡](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0)。本地700MB文件SHA在manifest。

每轮首例即出现native错误/内存低于1.5GiB/超时应停止新请求。始终finally+ExecStopPost恢复旧服务，不在原service中覆盖动态库或权重。只在无native错误且健康/普通事件/复杂故障分类均正确后，再回到统一Pi worker链路测试。
