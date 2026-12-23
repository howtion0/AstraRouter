# AstraRouter 外壳 3D 打印套件（STL + 多色 3MF）

本目录是从 [AstraRouter_Product.glb](../../docs/showcase/AstraRouter_Product.glb) 整机模型提取并面向 FDM / 光固化切片器（Bambu Studio、OrcaSlicer、PrusaSlicer、Cura、嘉立创 3D 打印）整理的可打印外壳分件包。

所有模型单位均为 **毫米（1 unit = 1.00 mm）**，已统一由渲染场景的 `Y-up` 转换为切片软件标准的 **`Z-up` 坐标系**，且底面均已归零贴平热床（`Z = 0.00 mm`），移除了仅用于渲染遮光的风道盲板（`Astra_Vent_Baffle`），使机身两侧共 **14 道散热百叶全部真实贯通**。

![打印盘排版与实装增强底座预览](print_plate_preview.png)

---

## 一键切片入口（推荐）

- **[AstraRouter_Enclosure_PrintKit.3mf](AstraRouter_Enclosure_PrintKit.3mf)**
  直接在 **Bambu Studio / OrcaSlicer / PrusaSlicer** 中打开即可：已按 **256 × 256 mm** 标准打印盘预排版，包含全部 10 个打印件（主壳已预先**顶面朝下倒置**以大幅减少内部悬空支撑），并按鼠尾草绿、小王子琥珀金、黑曜石黑、深空灰预分配了耗材颜色分组。

---

## 分件目录说明

### 1. `stl_printable_engineered/`（推荐实打增强件）

| 文件 | 尺寸 (X × Y × Z mm) | 说明 |
| --- | --- | --- |
| [E00_Unibody_Shell_PrintInverted.stl](stl_printable_engineered/E00_Unibody_Shell_PrintInverted.stl) | `136.0 × 98.2 × 54.0` | **一体主壳（顶面朝下倒扣打印版）**：利用 `118 × 78 mm` 平整顶面贴附热床，仅需在前视窗与后接口窗拱顶开启局部树状支撑 |
| [E01_Base_Tray_LubanCat3_M25.stl](stl_printable_engineered/E01_Base_Tray_LubanCat3_M25.stl) | `124.0 × 84.0 × 16.8` | **鲁班猫 3 实装增强底盘**：带 `124 × 84 mm` 底部防掉入止口台阶、`121.3 × 81.3 mm` 内嵌卡位唇边（单边预留 `0.35 mm` FDM 公差），并内置 **4 根 `49.0 × 58.0 mm` 标准孔距的 M2.5 沉头支撑柱**（高 `14.0 mm`，为背面 AX210 与同轴馈线留足净空） |
| [E02_Prince_Crown_FlatBottom.stl](stl_printable_engineered/E02_Prince_Crown_FlatBottom.stl) | `46.3 × 46.3 × 19.6` | **小王子星冕（平底免支撑精修版）**：底面已削平对齐 `Z = 0`，正放无需任何支撑即可稳固打印 |

### 2. `stl_parts/`（原版概念外观分件直出）

| 文件 | 尺寸 (X × Y × Z mm) | 建议耗材 / 颜色 | 支撑建议 |
| --- | --- | --- | --- |
| [01_Prince_Crown_Top.stl](stl_parts/01_Prince_Crown_Top.stl) | `46.3 × 46.3 × 19.6` | 琥珀金哑光 PLA (`#E09E19`) | 优先打印 `E02` 平底版（零支撑） |
| [02_Unibody_Shell_Main.stl](stl_parts/02_Unibody_Shell_Main.stl) | `136.0 × 98.2 × 54.0` | 鼠尾草绿哑光 PLA / PETG (`#687B4B`) | 优先使用 `E00` 倒扣姿态 + 局部树状支撑 |
| [03_Front_Visor_Panel.stl](stl_parts/03_Front_Visor_Panel.stl) | `111.6 × 36.0 × 7.0` | 黑色 / 半透烟熏色 PETG 或亚克力 | 背面贴床平放，**零支撑** |
| [04L_Paddle_Antenna_Left.stl](stl_parts/04L_Paddle_Antenna_Left.stl) | `68.0 × 28.0 × 5.2` | 琥珀金哑光 PLA (`#E09E19`) | 内侧面贴床平放，**零支撑** |
| [04R_Paddle_Antenna_Right.stl](stl_parts/04R_Paddle_Antenna_Right.stl) | `68.0 × 28.0 × 5.2` | 琥珀金哑光 PLA (`#E09E19`) | 内侧面贴床平放，**零支撑** |
| [05a_Base_Plate_Original.stl](stl_parts/05a_Base_Plate_Original.stl) | `120.0 × 80.0 × 4.0` | 深空灰 PLA / PETG (`#3A3A3C`) | 展示平板底盖（实装开发板请用 `E01`） |
| [05b_Rubber_Foot_x4.stl](stl_parts/05b_Rubber_Foot_x4.stl) | `18.3 × 18.3 × 6.8`（打印 4 个） | 黑色 / 鼠尾草绿 TPU 95A 或 PLA | 宽平面朝下贴床，**零支撑** |

---

## 推荐 FDM 切片参数

- **层高**：`0.16 mm`（兼顾星冕曲面细腻度与主壳圆角质感；赶时间可用 `0.20 mm` + 可变层高）
- **壁厚 / 墙数**：`3 层墙`（约 `1.2 mm`），顶/底壳层数 `4–5 层`
- **填充率**：`15% – 20%` 陀螺仪（Gyroid）或网格填充
- **耗材建议**：若装入真机长期通电运行 RK3576 + AX210，**主壳与 `E01` 底盘强烈建议使用哑光 PETG / ABS / ASA**（耐热性显著优于普通 PLA，避免散热器附近软化变形）；星冕与天线可用哑光 PLA 追求最佳表面质感。

---

## 真机实装前必读工程提示

1. **Type-C 供电走线净空**：LubanCat-3 的千兆网口与双层 USB 位于短边一侧（对准主壳后方开口），而 `Type-C PWR` 供电口与 `Mini-HDMI` 位于对侧短边（朝向主壳前视窗内壁，默认净空约 `4–5 mm`）。若装入真机通电，请搭配 **90° 超薄 FPC 弯头 Type-C 供电延长软排线** 从机身内部左右两侧宽敞风道（单侧留有 `33 mm` 走线空间）引向后方接口窗穿出，或在切片软件中用负零件在侧后方开一个 `12 × 6 mm` 电源出线槽。
2. **天线馈线穿孔**：概念外观件中的左右黄色桨叶天线为实心造型件；若要将内部内置 PCB 贴片天线或 SMA 接头引出至两侧桨叶，可在切片软件中按实际同轴线径添加 `Ø3.0 mm`（IPEX 同轴线）或 `Ø6.5 mm`（SMA 座）负圆柱通孔。
3. **尺寸公差校准**：不同打印机与耗材收缩率存在 `±0.15 mm` 差异。首次组装若发现 `E01` 底盘卡口偏紧，可在切片软件中将 `E01` 的 **X-Y 轮廓补偿调为 `-0.10 mm`**。
