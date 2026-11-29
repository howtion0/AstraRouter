# 状态：输入未齐，第一阶段受阻退出（非通过）

2026-11-28 本机（Kali Pi）实际响应并完成只读核查，随后按任务规则因输入缺失退出。旧 CLI exit0 不代表通过；本轮产物为本目录文档与核查日志。

## 本机真实核查结果

- 网络：DeepSeek API 出口经 `127.0.0.1:17898` 可用（api.deepseek.com TLS 建立、返回 401）。github.com 经代理返回 CONNECT 403，直连 TLS unexpected EOF。**只能调 DeepSeek，不能下载任何源码/headers/依赖**。上一轮“无凭据 TLS 验证恢复”仅确认 DeepSeek 出口，不是可下载依赖。
- `inputs/`、`build/`、`artifacts/`、`patches/` 均为空：无 IAX 源码、无目标 headers、无厂商源码。
- 本机两份内核树均不匹配运行内核：
  - 旧任务 `build/kernel-6.1`：46 MiB 稀疏 DTS，HEAD `32112b00...`（2026-11-17），非 -4。
  - `rk3566/sdk/kernel-6.1`：6.1.141、`linux-6.1-stan-rkr7`（rk3566/rk3568），非 rk3576 6.1.99。
- 工具链 gcc 10.3.1（arm-10.29 2021.07）已具备，与板端编译器一致，无需请求。
- 板端 `10.42.76.124` ping 通（0.648 ms），在线；本机无直接 SSH 凭据，headers 由协调者转出。

## 资源实测

- 本单元 cgroup：memory.max=384MiB、swap0、cpu 2 核、pids128；核查时 memory.current≈333MiB。
- 宿主 MemAvailable≈3.0 GiB（满足编译前 2432 MiB 门槛）；磁盘可用 24 GiB（>5 GiB）。

## 未执行（如实声明）

- 未下载大文件、未 git fetch、未编译、未创建编译容器、未安装/加载/卸载驱动、未改板网络/AP/监管/固件/DT/启动。
- 无补丁、无构建产物；所有 CSI/AP/FTM 运行结论均未验证、未声称。

## 阻断与下一步

- 阻断：REQUESTS.md 中 R1（IAX 源码）、R2（linux-6.1.99-4 的 iwlwifi 子树）、R3（目标 headers 工作副本）均未到齐。
- 协调者把上述文件放入 `inputs/` 后，`bash scripts/start.sh resume` 恢复；先按 reference/PORTING.md 构建**无 CSI 改动的厂商 iwlwifi 基线**，通过后再逐组移植。
- 按任务规则，缺精确输入即写明确阻碍并退出，不拼凑宣称通过。
