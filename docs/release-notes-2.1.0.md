# Clipchan v2.1.0（C+「温润桌面画布」）— 正式发布

> **本版定位**：C+「温润桌面画布」经精修后的正式版，谱系为 `7cc0d91（v1.2.1）→ 396961a（v1.3.0）→ v2.1.0`。
> **它不覆盖 `origin/main` 上已发布的 `v2.0.0`（`2c195bd`）**，也不改动该标签与 Release。

- 分支：`release/v2.1.0-cplus`（基于 `v1.3.0` 的 `396961a`）
- 标签：`v2.1.0`
- 版本号：`2.1.0`（工作区 6 处同步：根 `package.json`、`packages/desktop`、`packages/core`、`packages/ai`、`packages/mobile` 与 `packages/core/src/ui/SettingsView.tsx` 的 `APP_VERSION`）
- 基线差异：`v1.3.0 → v2.1.0` 之间为 C+ 升级与精修，未触碰 `main` 分支与 `v2.0.0`

## 核心升级

### ① C+ 三层温润纸感材质与原生感标题栏

- 三层材质体系：`rail`（侧栏底托）/ `bg`（纸面）/ `surface`（卡片与检查器基色），浅色以暖米纸面为底、深色为暖棕纸面，叠加内高光与两级柔影；深色主色改为雾青 `#78A3AA`（浅色 `#3D6870`）。
- 标题栏为 **Windows 原生感**：只保留窗口拖动区、返回与最小化 / 关闭，**不再绘制假 macOS 红黄绿圆点**。

### ② 158px 磨砂侧栏 + `浅色 | 深色 | 自动` 滑动胶囊 + 全站 `layoutId` 滑动动效

- 侧栏固定 `158px`，半透明磨砂（`backdrop-blur`）叠在纸面上，低频工具收在底部。
- 主题切换为 `浅色 | 深色 | 自动` 三段式滑动胶囊，选中底托随真实位置与宽度滑移。
- 导航、筛选、主题与操作胶囊统一用 Framer Motion 的 `layoutId` 共享底托，页面切换 420ms、导航 450ms、检查器 430ms，全部遵循 `prefers-reduced-motion`。

### ③ 右侧滑入 `InspectorPane` 实时检查器 + 统一 `28px` 徽章左轴对齐（49px）+ `Space 放大` / `Esc` 回焦

- 选中记录后右侧滑入检查器（约 430ms，内容滑入 460ms），复用全文 / 代码 / 图片 / 文件预览与编辑逻辑，支持复制、贴回、收藏、优化、OCR、二维码与存入片段库。
- 徽章与操作按钮统一 `28px` 高、左轴对齐（首行 49px 基线），选中描边预留 1px 不改变正文尺寸。
- 列表内 `Space` 放大预览、`Esc` 关闭并把焦点交回列表，保留当前选择、搜索词与滚动位置。

### ④ 招牌「提示词优化」双栏工作室

- 双栏对照：左原文、右结果；默认启用**土豆姐思维（`poteto`）**，可切回标准。
- `[待确认]` 使用**无括号琥珀待确认胶囊**（去掉方括号），正文仍保留待确认语义。
- 结果附**结构化改动说明**（删去的空话、待验证的根因、回归判据），独立于复制正文。
- `Ctrl+Enter` 提交并**防重入**（单次触发、运行中禁用），可「停止」保留部分结果；草稿与历史在离开页面后保留。

### ⑤ Inset Grouped 设置页

- 六个分组以 Inset Grouped 卡片呈现，组内控件统一圆角与内边距。
- 搜索设置**保留草稿**：输入关键词即索引分组、标题与别名，清空后恢复原草稿，不触发 IPC。
- `urlPreviewEnabled` **默认关闭**，需在「记录与隐私」中主动开启；快捷键展示区 **52px 等宽对齐**（`w-[52px]`），避免中文与英文键名错位。

### ⑥ K1–K11 键盘 / 搜索 / 粘贴 / 批量 / 清理保护修复与占位密钥脱敏

- 搜索框内 `Delete` 不再误删记录；编辑区 `Ctrl+Delete` 不发起清理；批量清理需二次确认。
- 筛选后方向键 / 回车只发送**可见项** ID；等待粘贴期间不再额外排队；按来源分组时数字键编号与实际发送 ID 一致。
- 小组件只操作组件内条目；单选文件走原格式；批量粘贴失败保留原有选择与顺序。
- 输入法组合期间（IME `229` / `isComposing`）屏蔽全局快捷键与预览；占位密钥统一脱敏，不在界面与日志中回显原始值。

## 本次产物校验（实测）

打包时间 2026-12-30 17:09（本地），架构 x64，版本 `2.1.0`，签名状态均为 `NotSigned`（未配置签名证书，Windows SmartScreen 可能提示未知发布者）。

| 文件 | 大小（字节） | SHA-256 | 签名状态 |
| --- | ---: | --- | --- |
| `Clipchan-Setup-2.1.0.exe` | 80,476,350 | `7E340B298C5DD2A26736F88A57938D4555922B7C837C9F3CED6089DBABF20276` | `NotSigned` |
| `Clipchan.exe`（免安装版） | 80,028,827 | `4C43DAD2737366D7D80697F553DDF3037B1C6C7F3FD2ABF7FA83A5D401D52211` | `NotSigned` |
| `Clipchan-Setup-2.1.0.exe.blockmap` | 85,372 | `7E6AD33966670D8110A36D1A8F4584FC7E013852270DF540F5703185F805FC24` | 非可执行文件，不适用 |

更新清单 `latest.yml`（electron-updater 默认读取文件名）实测内容：

- `version: 2.1.0`
- `path: Clipchan-Setup-2.1.0.exe`，`files[0].url` 同为 `Clipchan-Setup-2.1.0.exe`
- `size: 80476350`，与安装包实际字节数一致
- `sha512: InQ25awQ8d26Iuu2AyEKucQ99fNwAqEXky8dWpFEJ/qa/rUnqm5tkZPIlq6qNs1yC44Ov92FWszvK6cYwUoSbw==`，已用安装包重新计算 SHA-512 并 Base64 编码核对**完全一致**

## 验证记录（实测）

- 脱敏扫描：`git grep --untracked -IlF` 检索 `sk-` + `ant-` 前缀，退出码 1（0 命中）。
- `pnpm typecheck`：通过（`tsc -b --pretty false`）。
- `pnpm build:helper`：通过，`clipchan-helper.exe` 五个 `--layout` 结构体尺寸全部匹配（`SIZE_KEYBDINPUT=24`、`SIZE_MOUSEINPUT=32`、`SIZE_HARDWAREINPUT=8`、`SIZE_INPUT=40`、`SIZE_GUITHREADINFO=72`）。
- `pnpm test`：**94 个测试文件、2151 个用例全部通过**。
- `pnpm --filter '@clipchan/desktop' exec vite build`：通过（2220 模块，产物约 519.67 kB 主包）。
- `node scripts/build-main.mjs`：通过（`main.js` 1,994,154 B、`preload.js` 17,021 B、`smoke.html` 145 B）。
- electron-builder（`portable + nsis`，输出到 `release-v2.1.0/`）：通过。

## 待实机核验

- 中文输入法（IME 组合态）下快捷键屏蔽与候选窗行为。
- 跨应用真实贴回（含首次贴回、管理员权限窗口）。
- 多屏不同 DPI 缩放下的窗口尺寸与检查器布局。
- 自动更新链路：已发布正式 Release，`latest.yml` 与安装包的一致性已按上表核对。

## 下载说明

- **安装版** `Clipchan-Setup-2.1.0.exe`：推荐；安装到 `%LOCALAPPDATA%\Programs\Clipchan`，可从「设置 → 应用」卸载。
- **免安装版** `Clipchan.exe`：双击即用；每次启动先自解压到 `%TEMP%`，仅用于不能安装的场合。
- 升级说明：数据库结构无变化，不需要迁移、不需要卸载重装。
