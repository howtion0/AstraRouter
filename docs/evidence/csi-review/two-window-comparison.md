# 两个独立采集窗口的样本比较

2026-11-28，离线解码与只读板端核验。当前是**两个窗口各一帧**，不是同一窗口内连续两帧；没有时间热力图、刷新率或运动推断。

| 项目 | 首次成功窗口 | 手机共存窗口 |
| --- | --- | --- |
| 板端样本目录 | `/var/lib/astra-csi-trial.GzEZrB/samples/` | `/var/lib/astra-csi-trial.coexist-20261128/samples/` |
| 样本文件 | `sample-001.csiraw` | `sample-001.csiraw` |
| 文件 SHA256 | `de65230ad98f01c7b524ed720c41c84213b774511e30a1130f3adfb4e1139d76` | `07d1dc2dfc945c95228bbb6a3af42b1387f0eb8681714ac96ca7fefd5e173027` |
| 文件 / header / data bytes | 704 / 272 / 416 | 704 / 272 / 416 |
| RX × TX × tone | 2 × 1 × 52 | 2 × 1 × 52 |
| 非零复数点 | 104 / 104 | 104 / 104 |
| rate flags | `0xc100` / IAX NOHT20 | `0xc100` / IAX NOHT20 |
| 原始 seq 字节 | 0 | 0 |
| 原始 us 字段 | 48147383 | 27178630 |
| 自定义 timestamp / channel | 0 / 0，未注入 | 0 / 0，未注入 |

共存窗口目录通过只读 `find` 核实只有这一个 704-byte 文件；通过板端 `sudo -n sha256sum` 与 Mac 私有副本比对一致。Mac 原件在 `~/Desktop/lubancat-build-env-20261128/csi-reviewed-private/coexist-samples/`，未加入 Git。

结果：2 个不同整文件哈希、2 个不同 payload 哈希。两帧对应索引的 **104 个复数点全部不同**，排除了“同一 payload 文件复制两次”这种情况；但不能把差异归因于人体移动。相位未校准，两个窗口之间驱动/固件启动与无线条件也可能改变。两个头部的 source address 字段相同且不是全零或 IAX 的已知 invalid sentinel；未公布该地址，也没有与可验证 MAC/帧关联证据交叉匹配，因此不认定样本来自手机或指定设备。

两个 `us` 原始值不单调，不能将它们直接拼成跨窗口时间轴；`seq=0` 也不能证明连续序号。驱动统计的 headers/chunks/sent 计数与头部 seq 不是同一个字段。

可复现摘要：[two-window-comparison.json](two-window-comparison.json)。第二帧去标识 [decode JSON](coexist-sample-001-decode.json) 与 [104 点 CSV](coexist-sample-001-matrix.csv) 保留在 Git，离线比较工具为 [compare-csiraw.py](../../../src/csi-worker/native/collector/compare-csiraw.py)。工具最多接收 64 个文件，只按参数顺序比较，报告里明确不把它当时间顺序；不操作无线设备。

图形继续显示首次窗口的一帧。图中相对子载波轴已经明确标为 **IAX mapping**；其具体排序源码依据记录于 [visualization/README.md](../../../src/csi-worker/visualization/README.md)。此次没有将两帧混合到同一幅度/相位曲线，也没有添加虚构的时域效果。

父协调者另行核验了该共存窗口手机 60/60 ping 与 3/3 HTTPS 200；那是单次小流量连通性证据，不是本解码脚本复测，也不是吞吐性能、连续 CSI 或长期稳定性结论。
