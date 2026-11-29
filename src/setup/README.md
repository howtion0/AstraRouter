# Setup：构建与部署入口

这里保存整体构建清单和一次性构建入口。systemd 监督唯一 Node 主进程，setup 不另起常驻进程。Mac 保留代码与 Git 中转；板端真实验证的结果要与本机编译结果分别记录。

## 从仓库重建 TypeScript

需要 Node.js 24 或以上、npm，以及仓库根目录 `package-lock.json` 对应的依赖。首次依赖准备使用锁文件；网络受限时在 Mac 获取依赖后传到目标端，或使用已有缓存。构建入口本身不联网、不安装系统依赖、不调用模型、不启动服务。

```sh
# 在 AstraRouter 仓库根目录，首次准备依赖：
npm ci
# 已有完整 npm 缓存时可使用 npm ci --offline；缺包会明确失败。

node src/setup/build.mjs list
node src/setup/build.mjs build
node src/setup/build.mjs test
```

`test` 先顺序编译全部六个模块，再以 `--test-concurrency=1` 执行其测试入口，降低同时运行测试文件的内存峰值。根目录既有 `npm run build` / `npm test` 也覆盖同样六个模块；[modules.json](modules.json) 是 setup 和 runtime 安装脚本共享的清单。没有模块测试时不会静默略过。

构建输出始终在各模块自己的 `dist/`；Git 忽略这些可重新生成的 JavaScript。没有统一挪到根目录 artifacts，也不把多个 Node 服务当作“多线程运行”。

## 模块与产物位置

| 模块 | 自有代码 / TypeScript 产物 | 原生源码或依赖快照 | 原生产物与验收边界 |
| --- | --- | --- | --- |
| controller | `src/controller/` / `dist/` | 无需额外原生引擎 | 主进程、总线、队列与内存策略；板端运行证据单独保存 |
| router | `src/router/` / `dist/` | `upstream/linux-router/` | lnxrouter 是脚本；hostapd/dnsmasq/iptables 等由板端包管理准备 |
| agent-worker | `src/agent-worker/` / `dist/` | `upstream/pi-sdk/` | 实际执行锁定的 npm 包，源码快照供查阅与核验，不另编一个修改版 Pi |
| npu-worker | `src/npu-worker/` / `dist/` | `native/rkllm-chat/source/` | 同目录 `artifacts/` 是此前候选 DLL；`build/` 是重新构建输出。编译成功不代表模型分类质量通过 |
| tailscaled | `src/tailscaled/` / `dist/` | `native/sources/` | `native/artifacts/debian-arm64/` 保存 Debian 包；当前后端为 WireGuard，不应因目录名声称运行 Tailscale |
| csi-worker | `src/csi-worker/` / `dist/` | `native/reviewed-20261128/source/` | 同快照的 `artifacts/` 保存候选 `.ko`；TS 测试不会加载驱动，也不能证明采集到 CSI |

模型权重放 `src/npu-worker/models/` 的说明、清单及板端选择入口。先选一个兼容模型；Git 默认忽略 `.rkllm/.rknn` 大权重，不能要求读者全下七个模型，也不能将磁盘文件体积视为运行 RAM 上限。

## 原生组件分别构建

整体 TypeScript 构建**不会自动重编、安装或加载原生组件**：

- CSI：`src/csi-worker/native/reviewed-20261128/scripts/build.sh` 要求 `KERNEL_HEADERS` 与 `CROSS_COMPILE`，在已有受限 Linux 构建环境中执行 `-j1`。必须匹配目标 headers/config/Module.symvers，保留来源、日志、退出码、ARM64/vermagic/哈希。不可仅凭文件名或本机测试结果加载 `.ko`。
- RKLLM 服务候选：[`native/rkllm-chat/build.sh`](../npu-worker/native/rkllm-chat/build.sh) 使用该目录固定的 .NET SDK；依赖恢复、闭源 RKLLM runtime、NPU 驱动和模型另有前提。参见该目录 README，不自动替换旧模型服务。
- WireGuard：参见 [`native/README.md`](../tailscaled/native/README.md) 的 Debian 源包与补丁工作树步骤。当前回传的是发行版 ARM64 包，不能说已从源码逐字节重建。

各模块原始 `SOURCES.json`、SHA 清单、许可证、构建脚本及日志留在对应目录。建议每个待部署原生产物记录：文件路径/大小/SHA256、对应源码快照与补丁 SHA、工具链及目标架构、配置与 headers SHA、完整命令、退出码、测试等级（只编译 / 已加载 / 功能验证）。缺失项写 unknown，不推定成功。

## 离线完整性检查

```sh
python3 scripts/verify-source-snapshots.py
python3 -m unittest discover -s src/setup/tests -p 'test_*.py'
```

检查器仅读取模块内 `SOURCES.json` 和 `SHA256SUMS[.txt]`，流式计算 SHA256，校验已支持的快照、Pi packages、许可证和 archives 清单。缺文件、错误哈希、目录逃逸、未知 schema 均返回非零；不会改其他 agent 的清单，也不会自动下载。并行整理中清单尚未完成时，先让负责模块的人完成，不重新生成哈希掩盖差异。

本地自算校验只能证明与清单一致，不能独立证明官方签名、分发许可、ABI 或板端功能。Git clone 若没有被忽略的原始压缩包，严格检查会报缺失；按对应模块的固定来源获取入口补齐后再检查。

## 板端安装与无副作用验证

```sh
# Mac 或板端：只构建、测试，不 sudo，不装服务，不改网络
ASTRA_NODE="$(command -v node)" bash scripts/runtime-install.sh --check

# 仅在目标板部署窗口执行；会安装并重启统一服务
bash scripts/runtime-install.sh
```

[runtime-install.sh](../../scripts/runtime-install.sh) 使用同一清单，包含 CSI 构建和测试。无 `--check` 的安装仍按已有板部署布局 `/home/cat/AstraRouter` 与固定 Node 路径检查，避免拿另一 checkout 的通过结果重启旧代码。其他机器应先审阅 unit 路径，不能冒称通用安装已支持。

安装前需已经准备 `/opt/astra-router/vendor/lnxrouter`、原生系统依赖和私有配置。安装不自动烧录、替换内核、下载模型或验证 CSI。服务安装/重启属于部署操作，不与只读整理混做；运行与停止命令见 [RUNTIME.md](../../docs/RUNTIME.md)。
