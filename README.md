<p align="center">
  <img src="LcscAdKit/web/logo.svg" alt="LcscAdKit 图标" width="140" />
</p>

<h1 align="center">LcscAdKitLite (Altium Designer 立创选料扩展)</h1>

<p align="center">
  <strong>直接在 Altium Designer 内检索立创商城 / 嘉立创 EDA 元器件，高精预览符号、封装与真实 3D 模型，一键放置到原理图并同步合并入库。</strong>
</p>

<p align="center">
  <a href="https://github.com/SHIStones/LcscAdKitLite/releases/latest">下载最新安装包</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#使用说明">使用说明</a> ·
  <a href="#本地编译与打包">本地编译与打包</a>
</p>

---

## 写在开头

> [!NOTE]
> `LcscAdKitLite` 为专注 **LCSC CIS 选料与一键入库** 的精简公开发布版，已内置免 Python 环境安装向导与 GitHub Actions 自动打包流程；使用与二次开发请遵守仓库相关协议。

> 纯 Python 的 Altium `.LibPkg` / `.SchLib` / `.PcbLib` 二进制合并与导出架构参考自开源项目 [SHIStones/LcscSeekTools](https://github.com/SHIStones/LcscSeekTools)（基于 `kurveno/seex`）。

---

## LcscAdKitLite 现在能做啥？？？

### 立创选料与高精预览（LCSC CIS）
- [x] **站内实时检索**：直接在 Altium Designer 侧边面板按**立创编号**（如 `C53099`）、**厂商型号**、**封装**或**关键词**检索，实时展示厂商、封装、库存及阶梯单价。
- [x] **三视图实时渲染**：
  - **原理图符号预览**：矢量绘制，支持多单元切换与符号框增减宽（按 `100 mil` 栅格微调）。
  - **PCB 封装预览**：2D 焊盘、丝印与焊盘编号清晰显示，支持 **AD** / **Allegro** 双配色方案与缩放漫游。
  - **3D 芯片模型预览**：自动拉取并渲染真实 3D 模型（含芯片主体丝印与金属引脚），支持独立弹窗 360° 拖拽旋转与滚轮缩放。
- [x] **物料详情与规格书**：一键查看器件详细规格参数与打开 PDF 数据手册链接，支持放置前自由勾选输出文件（符号 / 封装 / 3D）及自定义重命名。

### 原理图放置与同步合并入库
- [x] **一键放置到原理图**：点击「**放置到原理图**」，自动向当前激活的原理图画布放置符号，智能计算下一个不重复位号（如 `U1`、`R1`），并自动挂载封装与 3D 模型。
- [x] **放置同步合并到器件库**（底部「查看规格书」左侧「**合并到库**」开关）：开启开关后，在保留常规单器件输出目录的同时，还会同步将当前器件的符号与封装合并进你指定的器件库：
  - **集成库包模式（`.LibPkg`）**：填写存放目录与库名称（默认 `立创器件库`），自动生成并持续更新 `.LibPkg` + `SCH.SchLib` + `PCB.PcbLib`，在 AD 中双击即可编译为 `.IntLib`；也可选择电脑中已有的 `.LibPkg` 继续追加。
  - **指定库文件模式（`.SchLib` / `.PcbLib`）**：直接追加合并进你指定的符号库与封装库（文件不存在时自动创建），并自动将符号中的封装模型链接（`RECORD=45`）指向目标 `.PcbLib`。
- [x] **3D 模型联动与去重控制**：
  - 合并入库的封装**是否嵌入 3D 模型**，严格跟随「封装与 3D → **自动绑定封装**」开关控制（关闭则仅合并 2D 封装，原地覆盖时会自动清理旧模型）。
  - 支持「**同料号/同名器件覆盖更新**」，防止反复放置产生 `_2` 冗余副本；若目标库当前在 AD 中处于打开且未修改状态，放置后自动刷新重载。

### 外观定制与工程兼容
- [x] **符号样式定制**：自定义电阻符号（锯齿形 / 长条形）、边框粗细、文字 / 边框 / 填充颜色、填充开关及 1 脚定位圆点样式，右侧提供 IC 与电阻双预览。
- [x] **封装与 3D 处理选项**：支持位号/注释机械层（`M5/M9`）、3D 模型层（`M15/M16`）、`0.05 mm` 原点标记（`M7/M8`）、自动绑定 3D 封装与去除立创 Logo。
- [x] **主题融合与零依赖运行**：支持深色 / 浅色 / 跟随 AD 自动切换，适配 CEF `WebAppHost` 与 WinForms `WebBrowser`；内置独立 Python 3.12 运行环境，无需本机额外安装 Python。

---

## 下载

从 [Latest Release](https://github.com/SHIStones/LcscAdKitLite/releases/latest) 下载最新打包版本：

| 文件 | 说明 |
| --- | --- |
| `LcscAdKit-Setup.exe` | **推荐** 单文件离线自解压安装程序，双击即可启动图形安装向导 |
| `LcscAdKit-v0.1.0-Setup.zip` | 便携离线压缩包，解压后可运行 `Installer.exe` 或 `一键安装.bat` |

> [!TIP]
> 本项目启用滚动最新构建：每次发布均自动更新唯一的 `latest` Release，确保直接下载到最新构建与对应源码。

---

## 支持的 Altium Designer 版本

> [!NOTE]
> 插件基于 Altium Designer DXP / ServerModule 扩展接口与 `ExtensionsRegistry.xml` 注册机制实现，原则上兼容主流 AD 版本。如遇特定版本适配问题，欢迎提 Issue 反馈。

- [x] `Altium Designer 18` ~ `Altium Designer 24`（已实测 `AD 20.6`、`AD 24.8`）

---

## 界面预览

> [!TIP]
> 以下截图均来自实际运行的 `LcscAdKit` 界面（深色主题自适应）。

<table>
  <tr>
    <td align="center"><img src="imgs/ui_01.png" width="600" alt="LCSC CIS 搜索与三视图预览" /><br /><sub>LCSC CIS 搜索、三视图预览与底部「合并到库」开关</sub></td>
    <td align="center"><img src="imgs/ui_02.png" width="600" alt="保存位置与合并到器件库设置" /><br /><sub>设置 → 保存位置（集成库包 .LibPkg / 指定 .SchLib & .PcbLib）</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="imgs/ui_03.png" width="600" alt="符号外观设置与实时预览" /><br /><sub>设置 → 符号样式定制与实时双预览</sub></td>
    <td align="center"><img src="imgs/ui_04.png" width="600" alt="封装与 3D 处理选项" /><br /><sub>设置 → 封装层配置与 3D 自动绑定设置</sub></td>
  </tr>
</table>

<p align="center">
  <img src="imgs/ui_05.png" width="540" alt="3D 模型独立放大交互预览" /><br />
  <sub>独立放大弹窗：3D STEP/OBJ 模型 360° 拖拽旋转与缩放预览</sub>
</p>

---

## 使用说明

1. **安装扩展**：
   * 方式 A（图形向导）：运行 `LcscAdKit-Setup.exe`（或解压 ZIP 后运行 `Installer.exe`），选择目标 Altium Designer 安装版本后点击 **一键安装**。
   * 方式 B（脚本免拦截安装）：解压 ZIP 后双击运行 `一键安装.bat`，可绕过部分 Windows 11 智能应用控制（SAC）对图形安装器的拦截。
2. **开启面板**：启动 Altium Designer，打开任意原理图文档，在右下角 **Panels** 菜单中勾选 **`LcscAdKit`**（或点击顶部菜单 `LcscAdKit → LCSC CIS`）。
3. **配置保存路径**：首次使用点击右上角 **设置 → 保存位置**，设定单器件 `封装目录`、`符号目录` 与可选 `3D 模型目录`；如需使用入库合并，配置 `.LibPkg` 存放目录或指定 `.SchLib` / `.PcbLib` 路径。
4. **搜索与放置**：搜索目标料号，确认符号/封装/3D 预览无误后点击 **放置到原理图**；打开「**合并到库**」开关则同步并入目标库。

> [!WARNING]
> **Windows 11 智能应用控制（SAC）提示**：若在个别 Windows 11 系统中出现 `DLL load failed ... 应用程序控制策略已阻止此文件`，可右键管理员运行安装包内的 `一键解除策略阻止.bat`（或关闭系统「智能应用控制」后重启 AD）。

---

## 工程结构

```text
├── .github/workflows/ci.yml   GitHub Actions 自动构建与滚动 Release 工作流
├── imgs/                      README 界面展示截图
└── LcscAdKit/
    ├── build.cmd              Windows 本地一键编译脚本 (csc)
    ├── LcscAdKit.sln          Visual Studio 解决方案
    ├── src/
    │   ├── LcscAdPlugin/      C# 插件本体 (DXP.ServerModule + WebAppHost / WebBrowser)
    │   ├── BackendLauncher/   后端进程启动守护器 (iDesignADBackend.exe)
    │   └── Installer/         独立图形安装/卸载向导 (Installer.exe)
    ├── backend/
    │   ├── lcsc_ad_kit/       本地 HTTP 服务、配置、检索缓存与放置票据队列
    │   └── lcsc_ecad_tools/   符号/封装构建、纯 Python .LibPkg / .SchLib / .PcbLib 合并引擎
    ├── web/                   前端单页界面与主题样式 (兼容 CEF 与 IE11/MSHTML)
    ├── deploy/                Altium 插件清单 (.ins / .rcs) 与绿色安装脚本
    └── tools/                 打包脚本 (build_dist.py)、策略解锁与调试工具
```

---

## 本地编译与打包

### 1. 编译 C# 插件与安装器（需本机安装 Altium Designer SDK）

```cmd
cd LcscAdKit
build.cmd "E:\Program Files\Altium\AD24"
```

### 2. 构建独立离线安装包与便携 ZIP（需提前装配 `LcscAdKit/runtime/` 与 7-Zip）

```powershell
python LcscAdKit/tools/build_dist.py
```

构建产物输出于 `dist/` 目录：
- `dist/LcscAdKit-Setup.exe`
- `dist/LcscAdKit-v0.1.0-Setup.zip`

---

## 参考与致谢

- 感谢开源项目 [SHIStones/LcscSeekTools](https://github.com/SHIStones/LcscSeekTools) 与 `kurveno/seex` 提供的立创元件解析、Altium 二进制结构及 `.LibPkg` / 合并导出思路。
- 感谢社区开发者对嘉立创 EDA 符号/封装与 3D 模型解析管线提供的技术积累与测试反馈。

---

## 请作者喝杯咖啡 ☕

如果 **LcscAdKitLite** 帮你省下了画库、找封装和整理器件库的时间，觉得这个小工具对你日常画板有帮助，欢迎顺手点一个 **Star** ⭐，也欢迎请作者喝杯咖啡 / 奶茶。你的支持会成为持续迭代修复 Bug、跟进适配新版 Altium Designer 的最大动力！

<table align="center">
  <tr>
    <td align="center">
      <img src="imgs/donate_alipay.jpg" width="240" alt="支付宝打赏码" /><br />
      <sub><b>支付宝打赏</b></sub>
    </td>
    <td align="center">
      <img src="imgs/donate_wechat.jpg" width="240" alt="微信打赏码" /><br />
      <sub><b>微信支付打赏</b></sub>
    </td>
  </tr>
</table>

