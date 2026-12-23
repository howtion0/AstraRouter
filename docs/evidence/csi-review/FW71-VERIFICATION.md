# AX210 API 71 连续 CSI 接力复核

2026-12-23，Mac 连接实际 LubanCat-3 / RK3576（Linux `6.1.99-rk3576`），对 12 月 1 日的私有样本、板端日志、候选产物与固件来源进行复核。原实验由此前调试会话完成，本次执行离线重新解码与板端只读核查。

## 已复核的四组实测

| 窗口 | 固件 / power_scheme | 样本数 | RX × TX × 子载波 |
| --- | --- | ---: | --- |
| `iso20261201-fw72ps1` | 72 / 1 | 1 | 2 × 1 × 52 |
| `iso20261201-fw71ps2` | 71 / 2，AP | 16 | 2 × 1 × 52 |
| `fw71ps1b-20261201` | 71 / 1，HT20 monitor | 48 | 2 × 2 × 56 |
| `apfw71ps1-20261201` | 71 / 1，AP | 64（采集器上限） | 2 × 1 × 52 |

使用仓库 `src/csi-worker/native/collector/decode-csiraw.py` 的 `decode` 函数重新读取私有归档所有 129 个 `.csiraw`，核对 `fw71-continuity-samples.sha256` 中的哈希，全部 129 个唯一哈希匹配，全部矩阵结构合法，无缺失或额外样本。两组 `iso20261201` 计数从板端再次读取，分别为 `headers=1 chunks=2 sent=1` 和 `headers=16 chunks=32 sent=16`，均 `invalid=0`。HT20 窗口为 `headers=48 chunks=192 sent=48 invalid=0`。详见 [原始试验日志索引](CONTINUITY-STATUS.md)。

固件版本是已验证的修复条件。闭源固件内部是否存在未释放槽位、状态机卡死等具体机制仍属假设，当前没有对应固件内部状态的直接证据。采集时长和样本上限决定了本轮验收范围，长期帧率、吞吐及 FTM 需要另行测量。

## 固定输入与完整性

| 项目 | 已核对的值 |
| --- | --- |
| Linux 内核 | `6.1.99-rk3576`，厂商固定参考源码 `1eb5e0460564d8092d039e1ea817a7be35900ffd` |
| IAX 源码 | `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21` |
| CSI MVM SHA256 | `68d0a530d50d8cc371a0c77e764ad28b25add2488dbcb2d0ade695248a22b4bb` |
| ARM64 collector SHA256（板端） | `5076f1527b80ca7a2b5db05024d73c9d68111e3ff2d81d370d17c92a32038a03` |
| Linux firmware 固定提交 | `8b07c1fb1d8de4259611a0cccaeda893d792cd91`，tag `20221012` |
| 固件文件 | `iwlwifi-ty-a0-gf-a0-71.ucode`，1,494,024 bytes |
| 内部版本 | `71.058653f6.0` |
| Git blob | `0e57917b11032da1c8ef45f168bb19fb3aadf442` |
| 固件 SHA256 | `a4a0c77a84f9bb279c5b4e83a8949073f4a93f248fcfff90ff2147ac658eba95` |

官方 Linux firmware 镜像实际下载的二进制与板端文件 SHA256 一致。IAX 固定提交中的同名固件也对应相同 Git blob。固件许可独立于项目代码许可。[官方固件文件](https://kernel.googlesource.com/pub/scm/linux/kernel/git/firmware/linux-firmware/+/8b07c1fb1d8de4259611a0cccaeda893d792cd91/iwlwifi-ty-a0-gf-a0-71.ucode) · [Intel 固件许可](https://kernel.googlesource.com/pub/scm/linux/kernel/git/firmware/linux-firmware/+/8b07c1fb1d8de4259611a0cccaeda893d792cd91/LICENCE.iwlwifi_firmware)

在开发主机的独立目录获取并校验所需单个文件即可。

```sh
curl --fail --location --max-time 60 \
  'https://kernel.googlesource.com/pub/scm/linux/kernel/git/firmware/linux-firmware/+/8b07c1fb1d8de4259611a0cccaeda893d792cd91/iwlwifi-ty-a0-gf-a0-71.ucode?format=TEXT' \
  -o fw71.b64
python3 -c 'import base64, pathlib; pathlib.Path("iwlwifi-ty-a0-gf-a0-71.ucode").write_bytes(base64.b64decode(pathlib.Path("fw71.b64").read_bytes()))'
shasum -a 256 iwlwifi-ty-a0-gf-a0-71.ucode
```

## 加载细节与后续工程

原实验保留原厂 core（MSI-X 9 个 RX 队列，`amsdu_size=0`），使用临时固件搜索路径和候选 MVM。`ethtool` 在成功窗口实际显示 `71.058653f6.0 ty-a0-gf-a0-72.uc`，说明临时查找时的请求文件名与固件内部版本不同。后续复现要核对内部版本，不能仅按文件名判断；旧 `fw-trial-*.sh` 目前固定的是 API 72 A/B，须适配后才能用于 API 71。

当前板端重新核对结果为原厂固件 `72.a764baac.0`、原 `wlan0` AP 信道 6（NOHT20）、`astra-runtime.service` active，三个 API 71 试验目录均有 `restored` 标记。候选 MVM 和已核验固件仍在板端 trial bundle。下一步基于原实验的独立回滚方式，归档可重用的 API 71 加载/恢复入口，连接有界 CSI 原生采集流与 Node Worker，然后补齐关联手机并发网络性能、FTM 与长时间稳定性验证。
