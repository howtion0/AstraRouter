# 从源码复现 AstraRouter

本仓库按模块保存自己的源码、必要上游源码快照、构建入口、固定依赖和小型产物。硬件基线是 LubanCat-3 / RK3576、实测 4GB、Debian 12 ARM64、内核 `6.1.99-rk3576`，内核 Debian 包版本 `6.1.99-rk3576-4`。换内核/板型后不能直接加载这里的 `.ko`。

## 先构建 TypeScript

在项目根目录使用 Node 24 与锁定 npm 依赖：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

这会构建六个模块并运行测试，不启动热点、模型或 VPN。生成文件在各模块 `dist/`；它们是可再生缓存，不进 Git。生产运行只有 Controller 的一个 Node 进程，各 TS 模块通过 Worker Threads 运行。`setup` 不另启常驻进程。

源码快照和产物哈希可离线复核：

```sh
python3 scripts/verify-source-snapshots.py
cc -O2 -Wall -Wextra -o /tmp/csi-reassembly-test \
  src/csi-worker/native/reviewed-20261128/tests/csi-reassembly-test.c
/tmp/csi-reassembly-test
```

`scripts/verify-pi-source.py` 需要 `vendor/pi-source` 中的 npm tarball 缓存（缺失时会联网下载到忽略 Git 的目录）。CSI 的 ARM64 模块只能在与 `6.1.99-rk3576` 匹配的 headers/工具链下重建，不能把 Mac 测试当作板端通过。

不能把 Mac 测试当作板端通过。2026-11-28 本机和板端各 93 项测试通过，另有鉴权 API 与服务崩溃恢复实测，见 [Controller 证据](evidence/controller/)。这不是 24 小时稳定性认证。

## 对应源码和产物

| 模块 | 源码 / 固定依赖 | 产物与构建入口 | 已验证边界 |
| --- | --- | --- | --- |
| setup | [src/setup](../src/setup/) | 统一构建/部署说明 | 安装会改变本任务服务，先读配置 |
| controller | [src/controller](../src/controller/) | npm build:controller → dist | 板端测试、API、崩溃拉起通过 |
| router | 自己的 TS + [linux-router 原文件](../src/router/upstream/linux-router/) | npm build:router；Bash 后端无需编译 | 曾实测手机 DHCP/DNS/HTTPS；吞吐未测 |
| agent-worker | 自己的 TS + [Pi SDK 源码](../src/agent-worker/upstream/) | npm build:agent；依赖根 lockfile | 曾真实 DeepSeek 调用通过，不代表自动工具执行 |
| npu-worker | TS loop 共用 Pi SDK；[C# 原生候选源码](../src/npu-worker/native/rkllm-chat/) | npm build:npu；native/build.sh；候选 DLL 在 artifacts | C# 构建成功；完整 skills 决策质量未通过 |
| tailscaled | [用户态 WireGuard 源码](../src/tailscaled/native/) | Debian 精确源包/构建说明；ARM64 deb 在 native/artifacts | 已安装并与 Windows 真实握手；非完整 Tailscale |
| csi-worker | [厂商 iwlwifi 子树 + CSI 修改](../src/csi-worker/native/reviewed-20261128/) | 独立 patch、C 测试、交叉构建脚本、ARM64 ko、collector | API 71 固件下 AP 共存 64 帧、HT20 monitor 48 帧，另有 AP 16 帧对照；常驻集成待完成 |

上游源码快照是只读参考或受记录补丁约束的构建输入，不用于夸大自研代码量；许可证和署名在各目录保留。Pi SDK 快照从实际 npm source map 还原，与锁定版本对应，但不是完整上游 monorepo；运行仍只安装根目录这一套依赖。

## 原生组件的边界

- WireGuard：现网运行的是 Debian 打包的 `wireguard-go`，本次没有自行编译该二进制。源码与 Debian packaging 可检查；重建所需 Go/系统环境见模块 README，不承诺字节一致复现。
- CSI：有效组合为原厂 core、候选 MVM 和官方 `71.058653f6.0` 固件。仓库保存驱动源码、候选产物和采集器，固件须从固定官方来源取得并校验。实际复核及安全加载边界见 [FW71 复核](evidence/csi-review/FW71-VERIFICATION.md)。构建还需匹配的内核 headers/config/生成文件与指定工具链。
- RKLLM：回传的是先前隔离编译的 C# 候选，生产旧服务未被其替换。原工程无可核对 Git commit；保留 MIT 许可并说明来源未知。闭源 Rockchip Runtime 和模型需要按其许可另行取得，不能由 DLL 成功构建推断推理正确。
- 模型：[只选一个](../src/npu-worker/models/README.md)。不默认全下载，不将数 GB 权重塞进 Git。模型文件大小不是运行内存。

## 与开发板对齐

Mac 是下载与 Git 中转；板端是实际运行验证环境。同步源码时保留私有配置在仓库之外，不复制 `.env`、VPN 私钥、模型或认证文件到 Git。

只运行 `npm test` 不会部署。实际安装入口见 [setup](../src/setup/README.md)；实验中的绝对路径、网段、接口和防火墙规则不能直接当作每台机器通用默认值。源码可重建与设备已配置是两件事。

所有二进制校验值是本次实算或固定官方元数据值，模块清单注明来源；自算 SHA256 证明内容一致，不能单独认证上游来源。构建产物时间戳、工具链、路径可能影响字节，除非单独验证，不声称可重复构建出完全相同字节。
