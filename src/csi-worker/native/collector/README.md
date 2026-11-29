# 最小原始 CSI 采集器

`csi-collect.c` 使用 Linux generic-netlink，不依赖 libnl。ARM64产物 `csi-collect.aarch64` 在受限Kali容器用官方aarch64-none-linux-gnu-gcc构建；板上已执行usage检查，实际event收取尚待验证。

```
aarch64-none-linux-gnu-gcc -std=gnu11 -O2 -Wall -Wextra -Werror csi-collect.c -o csi-collect.aarch64
cc -std=gnu11 -Wall -Wextra -Werror -fsanitize=address,undefined test-parser.c -o collector-test
./collector-test
```

维护窗口中，以root运行 `csi-collect.aarch64 wlan0 /root/private-csi-output 10 16`（输出目录必须已建且0700）。本程序只订阅，不启停CSI、不修改网卡。采集需协调者另行在debugfs设置有限count/timeout并显式enable。

最多30秒/64个样本，单event上限128KiB，header上限4096B、data上限60000B，拒绝截断/重复属性，文件0600、排他创建、禁止符号链接。文件格式：8字节ASCII `ASTRCSI1`，随后两个little-endian uint32(header字节数、data字节数)，随后未经解码的header/data。零样本退出3，不能算通过。有样本只证明收到结构完整的vendor事件，仍需匹配固件/格式验证是否真实有效CSI矩阵。合成parser测试绝不作为无线数据。
