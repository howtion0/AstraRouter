# 模型：只选一个下载，不要一次下载全部

**运行 AstraRouter 不需要七个模型全下载，更不需要同时加载。** 当前板卡已有模型时直接复用，无需从 Mac 再传一份。默认只调用已运行的 Qwen2.5 1.5B；其他模型是备选文件，并未逐个完成推理验收。

模型文件大小是磁盘占用，不是运行 RAM。加载时还需要运行时、上下文缓存及 NPU 映射等内存；4 GB 板不能凭文件“小于 4 GB”就断言跑得稳。七文件合计 **11.07 GB（10.31 GiB）磁盘**，全部存放不等于全部加载。任何切换须先评估现有模型服务和可用内存；本目录工具不会切换或启动模型。

| 模型 | 精确字节数 | GB（十进制） | GiB | GitHub Release 候选 |
|---|---:|---:|---:|---|
| Qwen2.5-1.5B | 1,384,979,988 | 1.38 | 1.29 | 单文件大小可行，许可/来源待核实 |
| Qwen2.5-3B | 2,357,307,316 | 2.36 | 2.20 | 超过 2 GiB，需分片或外部存储 |
| DeepSeek-R1-Distill-Qwen-1.5B | 1,384,979,860 | 1.38 | 1.29 | 单文件大小可行，许可/来源待核实 |
| Llama-3.2-1B-Instruct | 1,300,605,380 | 1.30 | 1.21 | 单文件大小可行，许可/来源待核实 |
| TinyLlama-1.1B-Chat-v1.0 | 700,987,756 | 0.70 | 0.65 | 单文件大小可行，许可/来源待核实 |
| internlm2-1_8b | 1,347,675,332 | 1.35 | 1.26 | 单文件大小可行，许可/来源待核实 |
| gemma-2b | 2,593,764,316 | 2.59 | 2.42 | 超过 2 GiB，需分片或外部存储 |

## 只获取所需的一个

在项目根目录执行；脚本没有“下载全部”选项：

```sh
# 下载完成后先校验这一个文件；不会联网
python3 src/npu-worker/models/get-model.py Qwen2.5-1.5B --verify

# 将来确认并发布精确转换版本后，manifest 会记录真实下载地址
python3 src/npu-worker/models/get-model.py Qwen2.5-1.5B
```

当前尚未发布 Release，manifest.downloadUrl 为空，脚本会明确停止。也可传 `--url https://已确认来源/精确文件名.rkllm`；只接受不含凭据的 HTTPS 地址，使用 curl 有界重试与续传，完成后核对大小与 SHA256，校验通过才重命名正式文件。已检测到百度网盘临时下载时拒绝重复下载。**`.downloading` 不是已完成的权重，也不能发布。**

已有板端文件可用 `nice -n 19 ionice -c 3 python3 src/npu-worker/models/link-board.py` 校验并建立符号链接；该脚本不下载、不复制、不加载模型。Mac 下载完成后的哈希必须与 manifest 一致，否则是不同转换版本或下载异常，不能直接混用。

## GitHub 发布状态

截至 2026-11-28：代码、清单和脚本可以提交 Git；权重尚未发布。七文件均超过普通 Git 的 100 MiB 限制，不应 `git add -f`。Release 官方说明每个附件小于 2 GiB，所以 Qwen2.5 3B、Gemma 2B 不能按单个附件上传；可在来源与许可确认后分片并发布每片及重组文件哈希，或者提供模型托管链接。其余五个只是尺寸适合，**不等于发布条件已全部满足**。

GitHub 官方资料：[普通 Git 文件大小](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)、[Release 附件限制](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)。两页面对 Release 限制存在表述差异（大文件页引用套餐 LFS 上限，Release 专页写 2 GiB），本项目保守按小于 2 GiB 准备。

## 来源与许可记录

manifest 的 SHA256 是板端串行计算的传输/一致性校验，不是厂商签名。现有文件仅根据名称推测对应上游模型，原转换仓库、提交、量化过程和分发声明尚未追溯；文件名相同不能证明来源相同。以下只确认上游公开许可入口，**不能据此认定这些现成 RKLLM 权重已满足再分发条件**。

| 候选上游 | 已查到的许可信息 | 官方来源 |
|---|---|---|
| Qwen2.5 1.5B | Apache-2.0 | [LICENSE](https://huggingface.co/Qwen/Qwen2.5-1.5B/blob/main/LICENSE) |
| Qwen2.5 3B | Qwen Research，非商业范围；商业需单独申请 | [LICENSE](https://huggingface.co/Qwen/Qwen2.5-3B/blob/main/LICENSE) |
| DeepSeek-R1 | 仓库 MIT；蒸馏底座条款也需对应核对 | [LICENSE](https://github.com/deepseek-ai/DeepSeek-R1/blob/main/LICENSE) |
| Llama 3.2 1B Instruct | Llama 3.2 Community License，包含协议副本及署名等要求 | [LICENSE](https://huggingface.co/meta-llama/Llama-3.2-1B-Instruct/blob/main/LICENSE.txt) |
| TinyLlama 1.1B Chat | 模型卡 Apache-2.0 | [模型卡](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0) |
| InternLM2 1.8B | 代码与权重许可区分；模型卡有商业申请入口 | [模型卡](https://huggingface.co/internlm/internlm2-1_8b) |
| Gemma 2B | Gemma Terms，须核对具体版本及分发条件 | [条款](https://ai.google.dev/gemma/terms) |

资料访问日期：2026-11-28。后续发布应同时记录确切转换来源和版本、对应 LICENSE/NOTICE，以及校验后的正式下载地址。未核实前保持候选状态，不伪造 Release 链接。

## 单模型发布准备

2026-11-28 已对本地 6 个完整权重重新核算，全部匹配 manifest。只选择最小 TinyLlama 作为 Release 候选，准备资料见 [release/TINYLLAMA-RELEASE-PLAN.md](release/TINYLLAMA-RELEASE-PLAN.md)。当前转换来源仍待追溯且 gh 未登录；没有创建 Release、没有上传权重、没有填写虚构下载 URL。
