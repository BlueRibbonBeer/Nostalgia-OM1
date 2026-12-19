# OM SYSTEM OM-1 · E143 v1.9

**仅限 OM SYSTEM OM-1（E143），原厂固件底版 v1.9。** 非官方固件存在导致相机异常或无法启动的风险，请备份相机设置与 SD 卡数据，并使用充满电的电池刷写。

## 兼容底版

- 机型：`OM SYSTEM OM-1`（型号代码 `E143`）
- 原厂固件：`OLY_E_143_1900_0000_0000.BIN`（v1.9，`240,779,264 B`）
- 底版 SHA-256：`342954a48b60bb900614791d6c44d2ba88a67e7a0e03a065069160daa5fbd75a`

请勿在 OM-3（E147）或 E-P1（E068）上刷入 E143 固件，也不要在 OM-1 上刷入其他机型固件。

## 真机已验证功能

- 机内固件版本显示（`v0.8.0-om1`）
- 走片窗胶卷盒（Film Box）UI、选卷与 SD 卡资源加载（`LOOKS.BIN` / `CURVES.BIN` / `PHYS.BIN` / `P00..P19.PHF` / `A53BENCH.DAT`）
- 滤镜总开关（Filter ON/OFF）
- 日期后背（Date Back）开关与成片右下角时间戳印字（`'年 月 日`）
- 实时取景色彩/影调预览：包含幂等影调防漂移保护（`O+3828 == O+3832`）与实时取景专用 12-bit R/G/B 伽马预览（切换胶卷实时生效、画面稳定不漂移）
- Cortex-A53 81 波段物理胶片暗房：
  - 基于 12-bit 线性 RAW 在双核 A53 上直出 20MP Q92 JPEG（含完整 EXIF 与旋转方向）
  - 通过原厂增量 DCF 接口注册至 PlayDB，单张端到端耗时约 `3.3s`
  - 使用高地址 DDR `pid=10`（`0xc0ac9c00..0xf3796f00`，813 MiB）配合 DMA 暂存，彻底避开低地址实时取景池与 PDAF/MDET 缓冲，无横色带、无损坏、无写卡死机

> 说明：上游默认的 `a53raw64`（`-DOPT_ALG_C`）会模拟胶片三层乳剂 MTF 散射并在 5MP 核心管线完成渲染后放大回 20MP（Q92 量化），因此直出胶片 JPG 的锐度与文件体积均显著低于 OM-1 原厂 LSF JPG，这与 OM-3 上游行为一致。

## 构建方法

需要 Python 3（含 `numpy`、`Pillow`）与 MN10300 交叉工具链（`mn10300-elf` binutils，例如 WSL 下的 `/root/binutils-2.43`）：

```bash
python firmware/build.py \
  --model E143 \
  --stock <path/to/OLY_E_143_1900_0000_0000.BIN> \
  --toolchain <mn10300-binutils-dir> \
  --out out_om1
```

构建产物位于 `out_om1/`：
- `out_om1/DCOLYMP/E1439999.BIN`：刷机固件
- `out_om1/OM3MOD/`：SD 卡胶卷与暗房资源目录

## 安装与刷写

1. 将 `out_om1/DCOLYMP/E1439999.BIN` 复制到 SD 卡根目录的 `DCOLYMP/E1439999.BIN`。
2. 将 `out_om1/OM3MOD/` 复制到 SD 卡根目录（若已有个人配方，合并目录时保留个人配方并更新 `A53BENCH.DAT` 等配套文件）。
3. 关机状态下按住 **OK** 开机触发固件更新，等待指示灯常亮完成后转闪烁再关机。
4. 建议保留官方 `OLY_E_143_1900_0000_0000.BIN`（改名为 `DCOLYMP/E1439999.BIN`）以便随时恢复原厂固件。

## 诊断日志（`OM3MOD/OM1A53.TXT`）

每次物理胶卷冲洗结束后，固件会在 SD 卡生成 `OM3MOD/OM1A53.TXT`（`OM1A53 v5` 格式，以 `---END---` 结尾），关键字段说明：

- `hits=shutter/bayer/ex/tone/mx/mxlv`：各钩子命中次数
- `pid=0000000a`：当前使用的高地址 DDR 池 ID（`0x0a` = `pid=10`，回退 `0x09` = `pid=9`）
- `date=00000001`：Date Back 开关状态
- `D0..4` / `D5..11`：快门采集、DMA、A53 RPC、`"64OK"`（`36344f4b`）、JPEG 长度与 DCF 注册状态（正常完成时 `D0=8, D4=0, D5=9, D11=3`）
- `REP=`：Cortex-A53 `a53raw64` 输出报告（含物理地址 `phys=0x2c0ac9c00`、白平衡、耗时与 JPEG 字节数）

## 架构概览

OM-1 移植代码位于 [firmware/om1.py](../firmware/om1.py) 与 [firmware/src/om1/](../firmware/src/om1/)，复用现有 `firmware/build.py` 入口（`--model E143` / `OM1`）：

- **代码空洞（仅使用两处 `0xFF` 区域）**：
  - `.fb_runtime`：`0x602f5000..0x6034d000`（Section 1 尾部，加载器字 `0x60045e3a`）
  - `.om1_ext`：`0x60f29000..0x6102b000`（Section 6 尾部，加载器字 `0x60045e52`）
- **地址校验**：[e143_verified.json](../firmware/src/om1/e143_verified.json) 保存所有已对原厂 v1.9 验证的钩子与符号地址，构建阶段自动校验。
- **高地址 DDR 与 DMA 暂存**：[om1_a53.inc](../firmware/src/om1/om1_a53.inc) 将 44 MiB 暗房工作缓冲分配于高地址 DDR `pid=10`（经 `WINMAP` 1:1 映射至 A53 物理地址 `0x2c0ac9c00..`）；MN10300 端不直接解引用高地址内存，控制页（256 B）、命令缓冲（4 KiB）、`.PHF` 与 JPEG（96 KiB 分块）均经 `.om1_ext` 末尾 64 B 对齐静态暂存缓冲与 `s2_dma_copy` 收发。
- **模块清单**：
  - [om1_core.inc](../firmware/src/om1/om1_core.inc)：启动初始化、读卡与后台轮询任务
  - [om1_engine.inc](../firmware/src/om1/om1_engine.inc)：影调幂等保护与实时取景 R/G/B 预览
  - [om1_filmbox.inc](../firmware/src/om1/om1_filmbox.inc) / [om1_vsc.inc](../firmware/src/om1/om1_vsc.inc)：胶卷盒 UI 与 OSD/VSC 渲染
  - [om1_fwver.inc](../firmware/src/om1/om1_fwver.inc)：固件版本号显示
  - [om1_a53.inc](../firmware/src/om1/om1_a53.inc)：Cortex-A53 81 波段物理暗房与 DCF 保存
  - [test_om1_emu.py](../firmware/src/om1/test_om1_emu.py)：基于 `om-emu` 的自动化端到端校验脚本（默认读取仓库根目录 `out_om1/`，可用环境变量 `OM1_OUT_DIR` 覆盖）
