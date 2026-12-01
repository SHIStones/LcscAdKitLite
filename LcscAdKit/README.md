# LcscAdKit (立创元器件 Altium Designer 扩展套件)

立创商城与嘉立创 EDA 元器件在 Altium Designer 中的检索、符号/封装/3D模型预览及一键放置扩展套件。

---

## 一、 功能特性

- **元器件检索**：在 Altium Designer 内直接检索立创商城数百万元器件规格、库存及价格。
- **高精预览**：
  - 原理图符号 (Schematic Symbol) 矢量预览。
  - PCB 封装焊盘 (Footprint) 2D 尺寸与丝印预览。
  - 真实 3D STEP / OBJ 芯片模型预览（包含黑色塑封主体与金属引脚渲染）。
- **一键放置**：支持将元器件符号与内嵌 3D 模型的 PCB 封装一键放置到当前原理图画布。
- **同步合并入库**：底部开启「合并到库」开关后，放置器件的同时支持将符号、封装（按「自动绑定封装」控制是否内嵌 3D）同步合并至 `.LibPkg` 集成库包或指定的 `.SchLib` / `.PcbLib`。
- **多版本兼容**：无缝支持 Altium Designer 18 / 19 / 20 / 21 / 22 / 23 / 24 等主流版本。
- **免依赖运行**：内置独立便携式 Python 运行环境与安装向导，开箱即用。

---

## 二、 工程结构

```
LcscAdKit/
├── README.md                  项目说明
├── build.cmd                  Windows 一键编译脚本 (csc)
├── LcscAdKit.sln              Visual Studio 解决方案
├── src/
│   ├── LcscAdPlugin/          C# 扩展插件 (基于 .NET Framework 4.8 与 Altium DXP 架构)
│   ├── BackendLauncher/       后端服务启动器
│   └── Installer/             独立安装向导 GUI
├── backend/                   Python 核心服务与元器件解析导出引擎
│   ├── lcsc_ad_kit/           Web 服务、会话、凭证调度与配置
│   └── lcsc_ecad_tools/       符号生成、封装构建与 3D STEP 数据导出
├── web/                       前端 UI 界面 (原生响应式组件)
├── deploy/                    扩展声明定义 (.ins / .rcs)
└── tools/                     构建、测试与安全策略工具
```

---

## 三、 本地编译与构建

### 1. 编译 C# 插件与安装器
```cmd
build.cmd "C:\Program Files\Altium\AD24"
```

### 2. 构建独立发布安装包
```powershell
python tools/build_dist.py
```
构建产物输出于 `dist/` 目录：
- `dist/LcscAdKit-Setup.exe`：单文件独立安装包。
- `dist/LcscAdKit-v0.1.0-Setup.zip`：便携离线绿色包。

---

## 四、 快速安装使用

1. 运行安装包中的 `一键安装.bat`（或启动图形安装向导 `Installer.exe`）。
2. 打开 Altium Designer，在右下角 **Panels** 面板中勾选 **LcscAdKit** 即可展开选料侧边栏。
