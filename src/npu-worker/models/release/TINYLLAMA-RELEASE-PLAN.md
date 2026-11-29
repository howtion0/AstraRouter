# TinyLlama 单模型 Release 准备

状态：**材料草稿，尚未创建或上传 GitHub Release**。本次只选一个模型；其余权重保持本地，不进入普通 Git，也不批量上传。

## 唯一权重候选

- 仓库：`howtion0/AstraRouter`
- 拟用 tag：`models-tinyllama-rk3576-v1`（尚未创建）
- 文件：`TinyLlama-1.1B-Chat-v1.0-rk3576-w4a16.rkllm`
- 本地路径：`src/npu-worker/models/TinyLlama-1.1B-Chat-v1.0-rk3576-w4a16.rkllm`
- 实测大小：700,987,756 字节（约 668.51 MiB）
- SHA256：`74000a40e1e8014c38c6c1d3db9de7caa000d14e0bbf2b26e22b25f2878025a2`
- 这个 SHA 与原板端 manifest 匹配，证明当前本地文件与记录一致；它不是厂商签名或来源真实性证明。

拟上传资产：仅上述权重、对应 `.sha256`、最终确认后的来源/转换记录及必要的 LICENSE/NOTICE。不要把整个 models 目录作为资产。

## 已核实和仍缺的信息

2026-11-28，全部 6 个本地完整 `.rkllm` 文件重新计算 SHA256 均与 manifest 一致，见 `inventory.json`。manifest 的 Llama-3.2-1B 文件当前不在本地目录；没有将其记为已下载。TinyLlama 是这 6 个中的最小文件。

[官方 TinyLlama 模型卡](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0) 标注 Apache-2.0。[官方项目 LICENSE](https://github.com/jzhang38/TinyLlama/blob/main/LICENSE) 提供 Apache-2.0 文本，但不能把项目代码的许可文件当作这个未知转换权重的完整来源证明。发布时应从确认的源版本保留适用许可和署名，列明转换修改，按适用条款保留 NOTICE。

当前 RKLLM 文件的原下载出处仍未追溯，需要它来给出来源和适用许可。转换者、原权重 revision、RKLLM Toolkit 精确版本、转换参数/脚本等技术元数据也未知，可以如实写明 unknown；不把每项元数据齐全当成再分发的硬性条件。板上 `/root/rkllm-chat/README.MD` 明确程序发布不提供模型，要求使用者另行准备；因此无法从服务代码仓库推定模型出处。[Rockchip 官方转换示例](https://github.com/airockchip/rknn-llm/blob/main/examples/rkllm_api_demo/README.md) 说明官方转换/模型库入口，但没有建立本文件 SHA 与官方转换产物的对应关系。以上来源访问日期为 2026-11-28。

此外，本机 `gh auth status` 当前显示未登录 GitHub。Git SSH push 可用与 Release API 身份认证是两回事；没有读取或输出 Token。

## 可执行的后续发布步骤

1. 确认此文件原下载出处并保留对应来源、适用许可和署名。无法确认的转换 revision/脚本/参数标注 unknown，不虚构，也不要求为发布额外完成一套转换审计。
2. 通过 GitHub CLI 自身登录流程恢复 Release API 认证；不要把 Token 写入项目或聊天。
3. 用现有验证入口再次验证唯一候选：
   ```sh
   python3 src/npu-worker/models/get-model.py TinyLlama-1.1B-Chat-v1.0 --verify
   ```
4. 来源、许可及认证均确认后，依据 `RELEASE-NOTES.draft.md` 更新正式说明，创建 **draft release**，上传单个权重与配套小文件；核对远端资产名称/字节数/下载校验，之后再发布。此文档不自动执行上传，当前没有草稿链接。
5. 只有实际发布、下载验证成功后，才把真实 URL 写回 `manifest.json` 的 `downloadUrl`。不要预填猜测 URL。

## 下载说明补丁

当前可执行的是本地 `--verify`；没有已发布 URL。正式 Release 可用后，用户运行同一 `get-model.py TinyLlama-1.1B-Chat-v1.0`，脚本仅下载该一个模型、验证完整大小与 SHA，并且不覆盖竞争下载。运行程序无需其他 5 个模型全部下载。

这次只准备分发材料，不证明 TinyLlama 在当前 RKLLM Runtime 上生成质量、NPU分类或端到端 Agent 行为已通过；推理验收另列证据。
