# 板端 RKLLM 服务源码与隔离候选

`source/` 是从板端 `/var/lib/astra-router/diagnostics/rkllm-template-20261128/source` 回传的 C# 候选源码，保留原服务 MIT 许可证（Copyright 2026 Husky）。原机器上的工程没有 Git 信息，尚未确认原项目 URL/commit；这是实机源码快照，不能虚称对应某个上游版本。

候选已经应用 [raw-chatml-opt-in.patch](../../diagnostics/raw-chatml-opt-in.patch)：只有显式设置 `ASTRA_RKLLM_RAW_CHATML=1` 才使用实验模板方式。原来的 `/root/rkllm-chat` 服务没有被覆盖。这里的源码与候选 DLL 对应，不代表原 AOT 可执行文件可由此逐字节重建。

板端 `/root/rkllm-chat` 的原始生产工程另存于 [original/](original/)，未打 patch，包含 C# 后端、Angular UI、Dockerfile、packaging 和 `config.json`；用于审计 `source/` 的差异，不由此构建候选。原始工程同样没有可核对的 Git URL/commit。

## 构建

板端已用 .NET SDK 10.0.300 构建成功，日志和退出码在本目录；`global.json` 固定这个 SDK。源码要求 ARM64 Linux 与可用的 NuGet 包缓存或网络。

```sh
cd src/npu-worker/native/rkllm-chat
sh build.sh
```

构建输出到 `build/`，生成 framework-dependent DLL，关闭 AOT 和单文件发布，依赖 .NET / ASP.NET Core 10 运行时。首次需要恢复 csproj 中固定版本的 NuGet 依赖；未承诺离线全依赖重建或字节一致重建。

`artifacts/` 回传的是此前板端构建的候选 DLL、deps/runtimeconfig，均有 SHA256；依赖 DLL 应由 `dotnet publish` 恢复，不能只复制主 DLL 就称可运行。没有复制模型、生产配置或未经许可的 Rockchip 闭源动态库。运行还需要匹配的 `librkllmrt.so`、NPU 驱动及一个兼容模型。

**目前只确认编译通过，完整 skills 分类质量尚未通过。** 不自动安装、替换或启动这份候选，不同时加载两份模型。实验及回滚步骤见 [CANDIDATE.md](../../diagnostics/CANDIDATE.md)。
