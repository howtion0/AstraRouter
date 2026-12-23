# LubanCat 3 + AX210 3D 装配

这是用户于 2026-11-30 提供的离线 3D 查看包，原始目录名 `LubanCat3_AX210_便携包`。它把 LubanCat 3、AX210 Mini-PCIe 网卡和装配关系做成可旋转的 Three.js 场景，方便看网卡、连接器和铜柱的位置。

![装配示意](../../docs/ax210-assembly.jpg)

## 运行

```sh
python3 hardware/ax210/start_viewer.py
```

macOS 也可以双击 `start_viewer.command`，Windows 双击 `start_viewer.bat`。脚本只监听 `127.0.0.1` 的临时端口，完全离线，不需要安装 Node.js。浏览器需要支持 WebGL。

无浏览器环境可用：

```sh
ASTRA_NO_BROWSER=1 python3 hardware/ax210/start_viewer.py
```

## 内容

| 路径 | 内容 |
| --- | --- |
| `LubanCat3_interactive.glb` | 带嵌入贴图的完整装配模型，查看器实际加载的文件 |
| `viewer/` | 离线 Three.js 页面；`vendor/three/` 只保留运行所需的 5 个模块 |
| `models/*.blend` | Blender 可编辑工程：整机装配和 AX210 网卡 |
| `renders/*.png` | Blender 生成的装配检查图；README 使用的是提亮后的 `docs/ax210-assembly.jpg` |
| `start_viewer.py` | 本地静态服务器；默认打开 `/viewer/` |
| `SHA256SUMS` | 本目录文件的一致性校验；不是发布者签名 |

查看器支持装配面、主板面、三分之四、右侧接口四个视角，AX210 拔出/插入动画、线框叠加和自动旋转。

## 边界

- 这是 **3D 示意**，不是机械结构图、加工图或电气连接图。尺寸、接口高度、天线净空和铜柱位置以实物、厂商文档和卡尺测量为准。
- 模型里的 85 × 56 mm 是查看器标注的板卡尺寸，不代表已经验证过外壳、散热器或天线间隙。
- 看到模型能装配，不等于真机装配通过，也不等于 AX210 的 PCIe、天线或 CSI 功能通过。
- 3D 模型和渲染由用户提供，未声明独立的上游来源/许可证；本仓库只作为项目资料保存。Three.js 按 MIT 许可，见 `viewer/vendor/three/LICENSE`。
- 不要把 `models/` 或 `renders/` 当成拆装顺序说明；拆装前先断电并防静电。
