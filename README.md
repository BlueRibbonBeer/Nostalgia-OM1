# Nostalgia-OM

**v0.8.0 预发布 · OM SYSTEM OM-3、OM SYSTEM OM-1 与 Olympus PEN E-P1**。在 LookLab 选择机型，制作胶卷卡或生成对应固件。

[下载 Releases](https://github.com/SengokuCola/Nostalgia-OM/releases) · [在线打开 LookLab](https://sengokucola.github.io/Nostalgia-OM/looklab/) · [使用指南](docs/USING.md) · [问题反馈](https://github.com/SengokuCola/Nostalgia-OM/issues)

## 支持的机型

| 机型 | 底版 | 可用范围 |
| --- | --- | --- |
| OM SYSTEM OM-3 · E147 | 原厂 1.1 | Beta · 81 波段物理暗房、日期后背、位移合成与走片窗胶卷盒。 |
| OM SYSTEM OM-1 · E143 | 原厂 1.9 | Beta · [OM-1 移植说明](docs/OM1.md)：走片窗胶卷盒、实时取景色彩/影调预览、日期后背、81 波段物理暗房（高地址 DDR `pid=10` + DMA 暂存，真机已验证无色带无死机）。 |
| Olympus PEN E-P1 · E068 | 原厂 1.4 或 BODY 2.6 | Alpha · [Fn 胶卷盒](docs/EP1.md)、简繁中文菜单、左键放大对焦、峰值与斑马纹。支持在[共用 OM3MOD 目录](docs/EP1.md#共用-om3mod-目录)浏览 20 卷，物理卷采用近似转换。 |

三台相机共用 [固件构建入口](firmware/build.py) 与 [版本号](firmware/VERSION)，各自生成对应机型的固件。请勿混刷不同机型安装包。

---

## E-P1 安装与选卷

打开 LookLab，选择 **E-P1 → 固件安装**，载入原厂 1.4 或 pen-ep-mods BODY 2.6。也可以下载 `Nostalgia-EP1-v0.8.0-Alpha.zip`，解压后双击 `E-P1.html`。输出为 `DCOLYMP/E0689999.BIN`。读卡与拍摄仍待真机验证，请先阅读[安装说明](docs/EP1.md)。

## OM-1（E143 原厂 1.9）构建与安装

使用同一构建入口指定 `--model E143` 生成 `DCOLYMP/E1439999.BIN` 与 `OM3MOD/`，详见 [OM-1 使用与架构说明](docs/OM1.md)。

## OM-3 实拍直出成片

![OM SYSTEM OM-3 机内直出实拍样片展示](docs/images/sample-showcase.jpg)

---

## 1. 81 波段物理胶片暗房

![81 波段物理胶片暗房工作流与显影预览图解](docs/images/physical-film-compare.png)

| 对比维度 | 一般胶片模拟 / LUT 滤镜 | Nostalgia-OM 物理胶片暗房 |
| :--- | :--- | :--- |
| **数据起点** | 8-bit 机内 JPG（高光已压缩） | **12-bit 线性 RAW** 直接冲洗 |
| **色彩建模** | 静态色相 / 饱和度偏移 | **81 波段可见光谱**（380–780nm） |
| **影调响应** | 简单 1D/3D 曲线 | **三层乳剂 H&D 曲线 + 层间化学抑制** |
| **高光与颗粒** | 易断层发灰、贴图式噪点 | **红橙防光晕（Halation）+ 有机银盐颗粒** |
| **显影体验** | 无过程，直接出图 | **4:3 实时暗房显影**（负片橙底反相 / 反转片正像浮现） |
| **自定义扩展** | 仅限原厂预设 | **独立 `.PHF` 物理胶卷包**，LookLab 自由定制写卡 |

- **用法**：用 LookLab 将 `.PHF` 物理胶卷包与 `A53BENCH.DAT` 写入 SD 卡 `OM3MOD/` → 打开胶卷盒选择**带彩虹条**的胶卷 → 直接拍摄即可在机内冲洗输出 20MP 胶片成片（含完整 EXIF）。

### OM-3 日期后背（Beta）

在胶卷盒选中带彩虹条的物理卷，**短按 INFO** 切换日期后背。底部亮起橙色「日期后背开」后，按 OK 确认选卷。开关默认关闭，所有物理卷共用，关机后保留。长按 OK 仍然控制胶卷滤镜。

日期取自拍摄时的机身时钟，按 `'年 月 日`（如 `'26 12 14`）印入暗房 JPEG 右下角，横竖拍自动转向。暗处光晕较浓，高光处会淡出。拍摄前请校准机身日期，已经印上的数字无法通过关闭开关去掉。普通卷、位移合成及 RAW 数据不受影响。

请配套更新 v0.8.0 固件、`OM3MOD/GUIDES.BIN` 和 `OM3MOD/A53BENCH.DAT`。旧版暗房引擎会忽略开关。当前已通过模拟器验证，待真机确认。

---

## 2. CMOS 偏移合成（28.3MP & XPan）

![CMOS 偏移合成模式像场利用图解](docs/images/shift-mode-principle.png)

![CMOS 偏移合成画幅尺寸与信噪比对比](docs/images/shift-mode-comparison.png)

- **用法**：确保 `OM3MOD/S2SHIFT.DAT` 已在卡中 → 机内 **自定义菜单 → 偏移模式** 选择 **四角合成（28.3MP）** 或 **XPan 宽幅拼接** → 握稳按快门即可机内自动合成（切回胶片卷自动退出）。

---

## 3. LookLab 暗房工作台 & 走片窗胶卷盒

![LookLab 暗房工作台界面](docs/images/looklab-darkroom.png)

- **走片窗胶卷盒与双风格自定义 UI**：支持原厂标准界面、「经典红黑」与「拟物胶片机」两套机内实时取景 HUD 与触控控制面板（覆盖机背屏与 EVF）；胶卷盒左侧选卷、右侧实时预览，**长按 OK** 开关滤镜并与菜单双向同步。
- **更多玩法**：裂像手动对焦辅助、走片窗过片锁、Cyber Card 赛博透卡、简体中文扩展菜单。
- **LookLab**：支持浏览器在线使用或从 [Releases](https://github.com/SengokuCola/Nostalgia-OM/releases) 下载 Windows 便携客户端（内置暗房调色、`.ORF` 预览与一键固件安装）。

---

## 安装（OM-3 原厂 1.1）

1. 在 [Releases](https://github.com/SengokuCola/Nostalgia-OM/releases) 下载 `Nostalgia-OM3-v0.8.0.zip` 并解压。
2. 生成并写入刷机文件（任选其一）：
   - **Windows 图形安装向导（免 Python）**：同时下载 `LookLab-v0.8.0-Windows-x64.exe` 打开顶部 **固件安装** 页签，选择解压后的补丁目录即可自动下载/校验原厂 1.1 固件、安全写入 SD 卡（自动保留已有个人配方）并备份恢复固件。
   - **脚本模式（Windows / macOS，需 Python 3）**：运行 `Make SD card files (Windows).bat` 或 `Make SD card files (Mac).command`，再将生成的 `DCOLYMP` 和 `OM3MOD` 复制到 SD 卡根目录（合并 `OM3MOD` 时保留已有个人配方，覆盖更新 `A53BENCH.DAT` 与 `S2SHIFT.DAT`）。
3. 关机状态下按住 **OK** 开机刷写；指示灯常亮约 5 分钟转闪烁后关机即完成。
4. 妥善保存 `restore/E1479999.BIN` 以便随时恢复原厂固件。

---

## 授权与署名

基于 [androidfanman/caduceus-om3](https://github.com/androidfanman/caduceus-om3)（v0.40.2）与 [cakelesscoder/caduceus-ep7](https://github.com/cakelesscoder/caduceus-ep7) 扩展开发。采用 Apache License 2.0（[LICENSE](LICENSE) · [NOTICE](NOTICE)）。
