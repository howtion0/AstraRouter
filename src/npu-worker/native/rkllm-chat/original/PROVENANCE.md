# 原始 RKLLM Chat 工程快照

`original/` 是从板端 `/root/rkllm-chat` 取回的原始工程，未应用 `raw-chatml-opt-in.patch`。它包含 C# 后端、Angular UI、Dockerfile、packaging、脚本和 `config.json`，用于审计 `../source/` 候选补丁的差异。

- 生产环境当时实际由 `/root/rkllm-chat` + `/root/models/model.rkllm` 提供服务；AstraRouter 没有替换它。
- 原工程没有可核对的 Git 元数据、远端 URL 或 commit；这里只保存实机文件，不虚构上游版本。
- `bin/`、`obj/`、`publish/`、模型权重和 Rockchip 闭源运行库没有复制；`publish/models` 在板端约 14 GB。
- MIT 许可证见 `LICENSE`，原 README 见 `README.MD`。
- `SHA256SUMS` 是本目录文件的一致性校验，不是发布者签名。

候选源码与补丁在 [`../source/`](../source/) 和 [`../../../diagnostics/raw-chatml-opt-in.patch`](../../../diagnostics/raw-chatml-opt-in.patch)。不要把本目录的原始文件与候选 DLL 当作同一构建结果。
