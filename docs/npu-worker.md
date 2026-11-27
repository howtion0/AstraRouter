# 本地小模型工作线程

实现和操作步骤见 [src/npu-worker/README.md](../src/npu-worker/README.md)。七个模型已完成板端串行 SHA256 检查，manifest 的校验值是本机实算，不是厂商签名或来源真实性证明。板端 models 中是原文件符号链接，未重新分配约 11 GB。

2026-11-28 板端测试：真实 Pi SDK 到已有 RKLLM API 的请求成功返回文本；Qwen2.5-1.5B 可能产生无关包裹文本，当前以唯一合法 JSON 对象校验决定是否接收，其余走 record 兜底。最新完整 skills 请求在 15 秒超时并进入 record 兜底（logs/npu-smoke.log），不能标为推理验收通过。只证明调用和防护链路，未证明复杂事件分类准确率，也未完成 24 小时稳定性验证。原始证据保存在板端 /home/cat/AstraRouter/logs/npu-*.log；持续运行和线程内存验收由统一宿主负责。

当前只有既有 Qwen2.5-1.5B 被实际调用，其他六个模型只做文件校验。转换来源、许可均未核实，不上传权重到普通 Git/GitHub。没有更改、停用或重复启动 rkllm-chat.service。
