# Nostalgia-OM 双机型模拟器

同一个本机页面可切换 Olympus PEN E-P1（E068）和 OM-3（E147）。仅读取电脑上的固件文件、测试图和虚拟卡。无需连接相机。原厂固件和字库、配方和相机照片均不随代码分发。

两款固件都使用 [Nostalgia-OM 主构建器](../../../firmware/build.py) 和 [同一版本号](../../../firmware/VERSION)。E-P1 的增量改动在 [firmware/src/ep1/](../../../firmware/src/ep1/)，示例和构建说明见 [E-P1 开发指南](../../../docs/EP1.md)。

## 运行

E068 开发镜像启用 `focusZoom` 时，在「应用启动」选择「放大对焦」的 7×、10× 或平移退出回放，也可执行 `--build --model E068 --mode app --scenario zoom --serve`。左键与倍率在模拟 RAM 内设置。机身代码负责按键扫描、放大切换与绘图。模拟器记录图像窗口和缩放寄存器，提供 IRQ 4 完成信号，不含传感器画面。详见[左键放大对焦](../../../docs/EP1.md#左键放大对焦)。

[放大退出回归测试](zoom-assignment.test.mjs) 用 `left → ok → ok` 和 `left → ok → fn` 分别核对控制面板与胶卷盒入口。`zoom.assist` 默认关闭，设为 `true` 或 `'busy'` 可在按 OK 前注入两组辅助对焦状态，覆盖不同的原厂按键处理路径。注入项记录在 `standIns`。这些条件可复现绿框滞留的现象，实机触发原因仍待确认。

已配置 WSL 的 Windows 环境可双击 [start.cmd](start.cmd)。Linux 或 WSL 在仓库根目录执行 `bash tools/emulator/dual/start.sh`。保持终端运行，打开输出的网址，用 Ctrl+C 关闭。指定参数时需显式加 `--serve` 才会提供交互页面。

- 已配置 `EP1_V26` 和 `OM3_TOOLCHAIN` 时，无参数启动会编译 E-P1。另有 `OM3_STOCK` 时同时编译 OM-3。预览端口由系统分配。两款机型各自的输出保存在同一轮运行的 `build/E068/` 和 `build/E147/` 目录。
- `--build` 从当前源码构建并测试，`--build-only` 只编译。可用 `--model E068` 或 `--model E147` 选择其一。需要 Python 3、NumPy 和 MN10300 工具链。E-P1 需要未修改的 BODY 2.6，或者由原厂 1.4 和 `--v26-recipe` 重建。构建后复核完整镜像和原始 OM 块。仅传 `--ep1` 加载未知改版时仍会拒绝执行。
- OM-3 预览沿用 [发布脚本](../../release-build.sh) 的功能参数。WSL 下如果已经安装本地 Docker 镜像 `caduceus-om3-dev:zh-cn`，启动器会使用它构建 OM-3，保证字体与发布环境一致。容器离线运行，仓库和输入只读。可将 `OM3_BUILD_IMAGE` 设为空使用本机 Python。
- 对照各版已有镜像时，用 `--serve --port 40680` 跳过编译。缺少上述 E-P1 底版或工具链时，无参数启动也会使用此模式。下文固定端口的链接指向该对照页面。

- 验证 E-P1 2.6 从复位进入菜单，打开 [Fn 影像模式](http://127.0.0.1:40680/#fn174)，在「应用启动」里点击「启动 Fn 交互」。用左右键切换 12 个模式，OK 退出。每次从复位重放该次按键序列，输入需等待几秒，一次最多 16 键。重启后恢复原始设置。下方的回放按钮可直接查看固定测试帧。
- 查看三版固件的[拍摄界面](http://127.0.0.1:40680/#camera)，切换机型并点击「除尘画面」「拍摄界面」或「按 OK」。2.6 还可比较「默认 Fn」和「Fn · 影像模式」。画面保留固件语言，黑色背景没有传感器图像。空卡槽会触发日文存储卡警告。
- E-P1 的「应用启动」和「交互」支持 `--language zh-CN`、`zh-TW`、`en` 和 `ja`。启用 `chineseMenus` 的新构建默认预览简体中文。原版镜像保持原有默认语言。应用启动使用固件自己的资源加载流程，交互测试直接装入对应的语言包。
- 启用 [Fn 胶卷盒](../../../docs/EP1.md#fn-胶卷盒) 的 E068 构建新增 `#film` 回放，命令行可用 `--model E068 --build --mode app --scenario film --serve`。从初始第 2 档按 Fn、左、左进入 ART6。应用启动中的 `display.filmBox` 记录固件提交的绘图任务；交互页的 `lcd.trace.filmBox` 来自独立执行的同一处调用。两者都从镜像读取图案。实际传感器画面和屏幕扫描未模拟。
- 测试配方和 EXIF 时，点击机型，选择「交互」并点击「启动交互」。回放编号可以查看回归测试的固定帧，切换到回放后需重新启动交互。服务一次保留一个会话。
- box03 在中文界面也显示 SD 卷名，JPEG 与 ORF 的描述沿用相机原值。单独的「EXIF」页使用英文环境。见[中文适配说明](../../../docs/EP1.md#简体和繁体中文)。
- E-P1 开发版启用 `omCard` 时，可在「交互」多选 [OM3MOD 文件](../../../docs/EP1.md#共用-om3mod-目录)。box08 默认用 Fn、左右键或拨轮循环浏览 20 卷，OK 装卷，MENU 取消。指定六个卷号或提供单独的 ART 文件会保留固定菜单。识别 LOOKS.BIN、PHYS.BIN、P00–P19.Y33 和可选的 SLOTS.TXT。固件执行校验、转换和盒面绘制，模拟器提供只读扇区服务。应用启动回放未挂载虚拟卡。
- E-P1 1.4 和 2.1 使用 OK → 右 → OK。测试环境将超级控制面板定位到影像模式，入口额外发送一次 OK 来展开它。2.6 可用 Fn → 右 → OK 选择第二个 ART 槽。支持左右方向和正反拨轮。MENU 在此表示返回，保留实时选择。实体拨轮与按键位置未校准。
- E-P1 2.6 的「虚拟 SD 卡与取景测试图」接受六个 LUT1 文件，单槽上限 1024 字节。启动或重启会话生效。相机程序判定每个文件是否有效，拒绝后保留对应内置槽。测试图在浏览器裁切为 320 × 240 亮度平面，模拟器计算峰值、斑马纹的索引和调色板，宿主合成预览。不会把原图发送到服务端。
- 三版 E-P1 都可展开「ART 六档亮度曲线对照」。单独选择槽位仅改变预览，曲线取自固件或经客机验证的 SD 数据。10 位亮度按比例转换为 8 位，ART5 取静态照片颗粒后的表。不模拟整套 TruePic 色彩、颗粒和光学效果。
- OM-3 使用 MENU → 下 → MENU 验证进入、移动与关闭菜单，交互时也可以转动拨轮、按 INFO 或半按快门。E147 使用上游常驻 Player 和 TFT 合成器，场景为模拟输入。
- 键盘支持方向键以及 F、O、M，分别对应 Fn、OK、MENU。只有当前机型支持的键会生效。

## 输入与环境

依赖 Node.js 24、Git、Python 3 和仓库 [setup.sh](../../../research/setup.sh) 配置的 [OM-Emu](https://github.com/flatpanda/om-emu)。沿用 [固定版本](../om-emu.pin)。运行 E147 还需对应的解包资源及 [本仓库的显示补丁](../CAMERA_FIDELITY.md)。启动器仅加载已有环境，不下载固件或更改上游检出。

`OM3_EMU` 指向上游检出的 `emu` 子目录。未指定时，启动器从 `$OM3_WORK/env.sh`、`$HOME/om3-work/env.sh` 或 `/opt/caduceus-om3-dev/env.sh` 加载环境。如果该环境另有独立的 `dual-lab/om-emu/emu`，启动器会使用该副本，便于保留开发中的本地改动。直接指定 `OM3_EMU` 会跳过自动查找。

| 版本 | 输入 | 实际验证范围 |
| --- | --- | --- |
| E-P1 原厂 1.4 | `EP1_STOCK` | 六项影像模式，37 个 EXIF 用例 |
| [E-P1 BODY 2.1](https://github.com/MrJoshMurray/ep1-film-mod/tree/d61aa4b2a302f6c5d7293abd5354eada2e9e2dd6) | `EP1_V21` | 六项影像模式及改名，37 个 EXIF 用例 |
| [E-P1 2.6](https://github.com/Ilia/pen-ep-mods/blob/main/builds/e-p1-v26.json) | `EP1_V26` | 十二项影像模式、Fn、SD、峰值、斑马纹、37 个 EXIF 序列化和 26 个胶片名用例 |
| OM-3 1.1 或本地构建 | `OM3_MAIN` 或 `--main` | 解码的 main.bin，定制版同时校验同目录 build.json，可选 p.elf |

E068 读取完整 .BIN 文件，验证五个块的头尾、校验和、镜像 SHA-256 和执行所需的代码及语言块。地址与版本对应关系见 [firmware.mjs](firmware.mjs)。支持重复传 `--ep1`，也可用 `EP1_BIN` 指定单个文件。未指定时启动器查找 `../ep1-test/DCOLYMP/E0689999.BIN`、`out-local/dual/ep1-21.bin` 和 `out-local/dual/ep1-26.bin`。Windows 路径用环境变量传入，命令行文件参数使用 WSL 路径。

## 命令和结果

```bash
bash tools/emulator/dual/start.sh --test
bash tools/emulator/dual/start.sh --build --serve
bash tools/emulator/dual/start.sh --model E068 --build --mode app --scenario fn174 --serve
bash tools/emulator/dual/start.sh --model E147 --build-only
bash tools/emulator/dual/start.sh --trace --serve --port 40680
bash tools/emulator/dual/start.sh --model E068 --mode boot --trace
bash tools/emulator/dual/start.sh --model E068 --mode app --trace
bash tools/emulator/dual/start.sh --model E068 --mode app \
  --ep1 out-local/dual/ep1-26.bin --scenario confirm --trace
bash tools/emulator/dual/start.sh --model E068 --mode exif
bash tools/emulator/dual/start.sh --model E068 --mode ui \
  --ep1 out-local/dual/ep1-26.bin --keys fn,right,ok
bash tools/emulator/dual/start.sh --model E147 --mode ui --keys menu,down,menu
```

- `--looks DIR` 指向含 ART1.LUT 至 ART6.LUT 的 LOOKS 目录。`--card FILE.omsd` 为 E147 导入内存卡镜像，修改不会写回。两种卡接口独立。
- `--trace` 记录最近的寄存器访问。`--limit` 设置启动或单次函数测试的指令上限，应用启动时覆盖场景预算。单独传入 `--limit` 时只执行严格启动，配合 `--scenario` 可指定其他场景。`--timeout` 设置每个工作进程单步的毫秒时限。`--keys` 适用于单一机型的 ui 模式。
- 每次运行在 `out-local/dual/runs/run-*` 下创建离线 index.html、report.json、分项 trace.json 和 PNG 帧。可用 `--out DIR` 更改父目录。报告可能含固件派生资源、SD 配方名称和亮度数据，仅供本机使用。
- 回归退出码 0 表示选中检查通过，1 表示失败，2 表示受阻。整组保留最严重的结果。单元测试验证已知的受阻行为，因此 `--test` 通过与整机验收受阻可以同时出现。没有对应固件时原生测试明确标为跳过。

## 如何解读 E-P1 启动与交互

每个机型、镜像、运行模式使用独立子进程，隔离 CPU、解释器缓存和 RAM。只共享同一份固定版本的 MN10300 执行核心。各条路径独立验收。

- **内核** 从 OE 块 0 的首条指令运行，检查内核、调度、用户任务、串口提示符和中断记录。使用逻辑闪存、擦除态设置区、模拟电源与定时中断。没有运行芯片内部更早的引导 ROM。
- **应用启动** 复位后运行调度器、应用、按键扫描、GUI 消息和显示任务。模拟 GPIO、ADC、定时器、部分串行总线和图像处理完成中断。使用空卡槽、模拟机构归位信号、近似时序和空传感器输入。SIO1 空闲时按高电平读取，SIO3 缺少真实控制器回复。默认原厂 1.4 会走片选错误分支。完整硬件验收仍为 `blocked`。
- **显示** 读取固件提交的绘图任务、位图、字形、调色板和实际选中的显示页，按 320 × 240 网格合成最多三层 OSD。图层顺序、透明度和 YCbCr 转换有估算成分。切换取景缓冲区和进入拍摄循环只验证控制流程。没有模拟真实成像、机械操作、写卡和原生 LCD 扫描。
- **交互** 以已知拍摄参数和模拟的 RTOS 收发接口驱动实际菜单事件循环，每次输入在重建的内存中回放按键历史。影像模式的预览、写入和退出由固件执行。菜单使用固件 OSD 命令和 ROM 字形，宿主借用单行模板合成 960 × 720 预览，颜色与布局有估算成分。独立菜单例程通过写入 `partial.status`，整机原生 LCD 扫描尚未验证，整体验收保持 `blocked`。
- **EXIF** 使用构造的拍摄上下文执行固件序列化程序。2.6 在交互中还用实际选中的 ART 映射与载入的字符串检查 JPEG、ORF 标签。这里只生成内存中的测试数据。

## 应用启动场景

在 `--mode app` 下使用 `--scenario` 单独复现一行。默认运行适用该版本的全部场景。每个场景都从一份新内存开始，按键回放由真实固件处理。

| 场景 | 输入和验证结果 |
| --- | --- |
| `start` | USB 拔下，严格执行。解释器在 `0x6f207817` 的 0 ÷ 0 处停止。 |
| `splash` | 运行至 2380 万条指令，三版均显示 DUST REDUCTION。 |
| `camera` | 早期按键在等待启动时被固件丢弃。后续进入拍摄事件循环，显示 M、ISO 200 和存储卡警告。 |
| `key` | 等到拍摄循环才发出按键。1.4 和 2.1 的 OK 打开控制栏，2.6 默认 Fn 分配为人脸识别，检测结果模拟为零。 |
| `fn174` | 仅 2.6。原版在模拟 RAM 中把设置 `0x8612` 从 362 临时换成 174。开发版默认值已经是 174 时仅读回核对。ADC 触发 Fn，补丁派发 OK，打开影像模式菜单。 |
| `right`、`confirm` | 仅 2.6。接续同样的 Fn 输入，增加右键和确认键，验证模式从 2（NATURAL）改为 3（FLAT），正常退出后仍保留 3。 |
| `pc`、`reset` | USB 已连接，后者还模拟一次主机复位。串口的 `tpc 27000201` 和「请稍候」来自电脑连接流程。 |
| `assisted`、`low` | USB 已连接，提前调用固件表生成例程 `0x6f20809c`。电池 ADC 900 和 0 分别显示「请稍候」和低电量。 |
| `scpu` | 让固件驱动片选，模拟 SIO3 就绪脉冲与发送 FIFO，记录发送字节。没有合成接收数据。 |

除严格执行和两组提前校准对照外，启动实验按 [MN10300 指令手册的 DIV 说明](https://www.bitsavers.org/components/panasonic/panaXseries/13250-040E_MN1030_MN103S_Series_Instruction_Manual.pdf#page=68) 设置溢出标志。硬件对商和余数未作保证，这里假定均为零，仅允许在已校验的特定指令和寄存器状态下继续。稍后固件自己生成校准表。报告中的 `division`、`calibration.observed` 和 `standIns` 记录这些条件。

`ipc.requests` 跟踪部分 GUI 和启动服务请求，按任务、队列及消息标识配对。截帧时没有收到回复可能表示请求仍在执行。`guiQueue` 记录按钮电平变化、派发和处理例程。`guiQueue.pictureMode` 记录菜单进入、写入和退出状态。达到指令预算只代表停止采样。撤掉部分外设中断后可复现的停机分支由 [boot.test.mjs](boot.test.mjs) 单独覆盖。

E-P1 EXIF 用例改编自 [Ilia 的测试工具](https://github.com/Ilia/pen-ep-mods/tree/main/research_notes/E-P1%20film%20name%20EXIF)，授权见 [exif-LICENSE.txt](exif-LICENSE.txt)。启动和外设参考 [E-P1 模拟研究记录](https://github.com/Ilia/pen-ep-mods/blob/main/docs/specs/issue-97-emulator-harness.md)。2.1 曲线布局参考 [ep1-film-mod 构建清单](https://github.com/MrJoshMurray/ep1-film-mod/blob/d61aa4b2a302f6c5d7293abd5354eada2e9e2dd6/build.json)。
