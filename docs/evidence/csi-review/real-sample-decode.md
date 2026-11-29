# 真实 CSI 单样本独立解码

2026-11-28，只读读取板端第三轮 trial 文件，在 Mac 离线解码。没有为解码加载模块、修改 AP 或生成无线流量。

## 已证明的层级

取得一条由本项目 collector 保存的 vendor CSI 事件；其封装、头部数据长度、接收/发送维度和载荷长度一致。按照固定 IAX 上游的显式算法，已经解码为 **2 RX × 1 TX × 52 tone 的未校准复数矩阵，共 104 个点**，104 点全部非零。不是用任意 int16 排列猜出的矩阵，也不是合成样本。

尚未证明：连续采集稳定性、真实帧序号连续性、每帧对应哪台设备、绝对/相对相位校准、幅度物理单位、FTM 距离，或人体活动识别。此次单样本不证明长期 AP 与 CSI 共存性能。

## 原件与传输一致性

- 板端：`/var/lib/astra-csi-trial.GzEZrB/samples/sample-001.csiraw`，通过 `ssh astra-board 'sudo -n cat …'` 读取；没有写板端文件。
- Mac 私有原件：`~/Library/Caches/AstraRouter/diagnostics/csi-sample-20261128/sample-001.csiraw`。
- 原件 704 bytes，板/Mac 双端 SHA256 一致：`de65230ad98f01c7b524ed720c41c84213b774511e30a1130f3adfb4e1139d76`。
- 原始头部包含设备标识，未复制到 Git；Git 中保留去设备标识的 [解析摘要](sample-001-decode.json) 和 [104 点 CSV](sample-001-matrix.csv)。CSV 的 `rx/tx/tone` 都是从零开始的存储索引，tone 不是频率或信道号。
- CSV SHA256：`57b69d95945e838f5955b6b25baf1b8546c507a9b7bcb056b8d453725166a11c`。
- 摘要 SHA256：`1acd8b88606fc2d6bb2b525911d9633362249b7e491a1018d9024dab4a3e8f3a`。

## 逐层检查

| 检查 | 结果 |
| --- | --- |
| collector 自定义封装 | `ASTRCSI1` + 两个 LE uint32 长度 + header + data |
| 文件长度 | `704 = 16 + 272 + 416`，无截断或尾随数据 |
| header 自述 csi_len | 416，与 data 长度相等 |
| header nrx / ntx / ntone | 2 / 1 / 52 |
| 维度长度 | `2 × 1 × 52 × 4 = 416` |
| I/Q 存储顺序 | 每点 LE signed int16 imaginary，然后 LE signed int16 real |
| 矩阵遍历 | rx 外层、tx 中层、tone 内层 |
| 非零载荷 | 305/416 bytes；104/104 complex points 非零 |
| rate_n_flags | `0xc100`，按固定 IAX 定义为 legacy OFDM / NOHT，20 MHz |
| RX0 数值 | real −137…211，imag −149…210；首点 `45 − 149j` |
| RX1 数值 | real −173…178，imag −202…131；首点 `−173 − 29j` |
| IAX RSSI 字段解释 | −15、−34；未另行校准 |

未插值或替换 pilot/DC 点，没有把矩阵数值换算为 dBm，也没有对幅相做去趋势、归一化或平滑。上游 `subcarrier.m` 对 NOHT20 给出 −26…−1、1…26 的 52 个存储 tone 对应及 ±7/±21 pilot 位置；当前 CSV 只保存原始索引和值，避免将插值结果混入证据。

## 时间、信道与帧计数限制

header 原始 `seq` 字节为 0、`us` 字段为 48147383、`ftm` 字段为 2428079832。保留数值但不推断墙钟、连续帧计数或 FTM 测距。当前只有一个事件，不能证明帧序列单调或丢帧率。

offset 208 的 `ts` 和 offset 216 的 `channel` 都为 0。它们在 IAX 中由 `flq_expand_csi_hdr` 注入：先写主机 `ktime_get_real_ns()`，再写缓存 RX descriptor 的 channel；上游注释自己指出异步处理及重排序风险。本次最小移植没有引入该注入逻辑，因此这两处零值不是“无线运行在信道 0”的证据，也不能当作有效时间戳。后续若增加采集时间应明确另存接收时刻，不能冒充空中帧时刻或直接取不匹配的最近 RX descriptor。

## 来源与复现

格式依据固定上游 commit `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`，访问日期 2026-11-28：

- [iaxcsi.h](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/cpp/iaxcsi.h)：packed header 字段偏移和长度例表；缓存 SHA256 `8aebf047ff1681447185db338c3f1c74da31f60b273b1751d5a7d12555e5d1a6`。
- [iaxcsi.m](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/matlab/iaxcsi.m)：`get_csi` 明确 signed LE I/Q 顺序及三重循环；SHA256 `72f11834224ea217ae8860731b85c075998f9c891a6387fff8676e0c86c588ca`。
- [subcarrier.m](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/matlab/subcarrier.m)：NOHT20 子载波索引；SHA256 `f5ec123bcb5efd6ce5c9f184e7a4ad682ab113082f1799d41cae6a12e9de8b9c`。
- [iwl_fw_api_rs.h](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/csi/iaxcsi/cpp/iwl_fw_api_rs.h)：rate bit definitions；SHA256 `c45d476a5ed617ae20d43062004b2387ef1fa05e36a4f0758c80b869e965aa2d`。
- [flq-mvm.c](https://github.com/fflq/iax/blob/20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21/iwlwifi/iaxcsi-iwlwifi/drivers/net/wireless/intel/iwlwifi/mvm/flq-mvm.c)：自定义 timestamp/channel 注入来源。

本轮新取三份 decoder 文件还逐项核对了该固定 Git tree 的 blob SHA1。以上 SHA256 为自算一致性校验，不是厂商签名。上游算法依据不等于 Intel 对所有固件版本的格式保证；本报告限定当前捕获及格式。

本项目 [decode-csiraw.py](../../../src/csi-worker/native/collector/decode-csiraw.py) 仅用 Python 标准库，显式读取小端字段，严格检查总长度、头内长度与受限维度，避免直接转换未对齐 C struct。

```bash
python3 src/csi-worker/native/collector/decode-csiraw.py \
  "$HOME/Library/Caches/AstraRouter/diagnostics/csi-sample-20261128/sample-001.csiraw" \
  --matrix --csv /tmp/astra-sample-001-new.csv
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover \
  -s src/csi-worker/native/collector -p 'test_decode_csiraw.py'
```

CSV 输出拒绝覆盖。离线测试 3 项通过：正负 I/Q 与 RX 顺序、截断/尾随/魔数拒绝、矛盾长度及无效维度拒绝。测试中的合成字节只用于验证 parser，不属于采集证据。
