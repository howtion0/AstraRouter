# 板端 CSI 原始样本归档

2026-11-29 从 RK3576 取回。原始目录是板端 `/var/lib/astra-csi-trial.*`，共 26 个试验窗口、18 个 `.csiraw`、138 MB（含每个窗口的候选 `.ko`、日志和私有 MAC 文件）。Mac 私有缓存：

```text
~/Library/Caches/AstraRouter/board-20261129/
```

该目录权限 `0700`，不进入 Git；仓库只保留去标识的矩阵、解码摘要、日志和本清单。`.private` 文件、Wi-Fi 凭据、设备原始 MAC、固件 `.ucode` 和完整内核转储都不提交。

## 样本清单

每个 `.csiraw` 都是**一个窗口内的一条样本**。全部窗口的驱动计数均为 `headers=1`；没有一次得到同加载内的第二帧，不能把 18 行合并成 18 帧连续流。

| 窗口 | 文件 | 字节 | SHA256 |
| --- | --- | ---: | --- |
| GzEZrB | sample-001.csiraw | 704 | `de65230ad98f01c7b524ed720c41c84213b774511e30a1130f3adfb4e1139d76` |
| amsdu-20261128 | sample-001.csiraw | 1184 | `bf53f9a7ac883b031fb339c3758d13777aa6145ef59b839e6aa53bd10249ac24` |
| coexist-20261128 | sample-001.csiraw | 704 | `07d1dc2dfc945c95228bbb6a3af42b1387f0eb8681714ac96ca7fefd5e173027` |
| combo-20261128 | sample-001.csiraw | 1184 | `da77938bead22d458cb99a099d7b4e3b8003ec058518623c1a8dccb3405dcaa5` |
| counteroff-20261128 | sample-001.csiraw | 704 | `b5ce212d7f6c74fab80fdb5875c1d5895b01910768092e62d33df10e3d2ba73d` |
| diag-20261128 | sample-001.csiraw | 704 | `56f647affa635a4bb693e082c99ead56c8f31725fd0ae44a05742ac14b7c17e9` |
| fw72-20261128 | sample-001.csiraw | 704 | `a80a862da63f7025494e3f30cc359d4b149ce9f04b5e625c6088c3ba70e5f667` |
| ht20c-20261128 | sample-001.csiraw | 704 | `265d9d91fb1481abc7440bf8b52a97dd99713148324bb00445cf749a7481dad1` |
| ht20large-20261128 | sample-001.csiraw | 704 | `f7fb04446106c0707dbb628a223db8cdcaeeb2be0d2cab20c56ce80dc5e4a3b3` |
| htfilter-20261128 | sample-001.csiraw | 1184 | `c5bd6412822aa88faac1e0d85b95af4e3be61528898e77c8106aaa47d0aa4516` |
| iaxflags-20261128 | sample-001.csiraw | 704 | `0a2b49d7c48650214b5e2f8f3be6810928a3165f57c309ecbef01dccef0e1e17` |
| intervaloff-20261128 | sample-001.csiraw | 704 | `7e7fb3c2c3fcd96a433eef3fc5db137ff06c4aec7849cd39195af1f63ebb0b1a` |
| monitor-20261128 | sample-001.csiraw | 1184 | `c1d3e6c5dd5d50332f9f17ee915636d6d12847de956dd32b9aec377657498825` |
| noop-20261128 | sample-001.csiraw | 704 | `0acaac618a2edeede195e4d01d663daaeb904c996f55810f4820f2cfa41b4673` |
| phonefilter-20261128 | sample-001.csiraw | 1184 | `875b83afc5125d946d63256299b9c727b5f5d0ead06bc5061853c44129838b75` |
| puremonitorb-20261129 | sample-001.csiraw | 1184 | `c4d5ba3697e497b87faa950ca72a292a7bb28fad4196a5f0cbe94071b243b861` |
| rearm-20261128 | sample-001.csiraw | 704 | `e45fb640c585ce5fb0e51c63383d86dc2266f3945a621c9b76f19425f21744c2` |
| rxdiag-20261128 | sample-001.csiraw | 1184 | `17c49b0e0d4f2cced2e8ad97082e9cf7200683f83aa201463bc053e1bc62df77` |

704 B = 16 B 封装 + 272 B CSI header + 416 B payload；1184 B = 16 B + 272 B + 896 B。两者都已由用户态 collector 写出，但 896 B 的矩阵维度尚未逐一独立解码，不能从长度推断更多内容。

## 历史模块与日志

26 个窗口里共有 **11 个不同的 `iwlwifi.ko`/`iwlmvm.ko` 构建**。仓库只保留最终的一对 `.ko` 和 `source/`，并另见 [artifacts/README.md](../../../src/csi-worker/native/reviewed-20261128/artifacts/README.md)。其余构建、`.private` MAC 文件、`router-config.json.private`、`hostapd.original.private` 和固件只在私有缓存，不能提交。

原始计数和失败原因摘要见 [CONTINUITY-STATUS.md](CONTINUITY-STATUS.md)；不要用本清单的 18 个样本宣称连续采集通过。

## 可视化

18 个单帧的 RX0/RX1 原始幅度总览（26 个窗口的漏斗 + 每窗口 1 个 header 的计数）在 [csi-trial-overview.svg](../../../src/csi-worker/visualization/output/csi-trial-overview.svg)。每一行是一个独立窗口，不是时间序列；生成脚本和输入 JSON 见 [visualization/README.md](../../../src/csi-worker/visualization/README.md)。
