# Clipchan v2.0.0 行业调研与代码技术深度分析报告

- **日期**：2026-12-29
- **基线仓库**：`C:\Users\Administrator\Desktop\03_项目与工具\剪贴板`（分支 `main`，提交 `7cc0d91`，版本 `v1.2.1`）
- **定位**：Clipchan v2.0.0 全体 GPT 团队（产品 / UI / 桌面主进程 / 前端工作台）与 `dsh` 发布专员的共享权威输入。

> 本文严格基于源码核验与 2025–2026 公开行业标杆调研编写；不包含任何真实或虚构密钥字面量、凭据或个人隐私信息。

---

## 一、2025–2026 行业标杆深度对标

| 标杆产品 | 核心定位 | 值得 Clipchan v2.0.0 吸收的设计与能力 |
| --- | --- | --- |
| **Raycast Clipboard History**（Windows 2.0 / macOS） | 键盘优先的启动器级剪贴板历史 | **Master–Detail 左右分栏工作台**（左侧高密度列表一屏 9–12 条 + 右侧动态预览检查器）；冷灰黑曜石深色 / 纯净冷白浅色 + 1px 微描边；全局热键 Toggle 唤起即聚焦搜索框、默认选中首条、框内 `Enter` 即刷新防抖并粘贴回原窗口后隐藏；**`Ctrl+K` 命令动作面板（Action Palette）**收敛所有次级操作。 |
| **Paste**（4.0 / 5.0） | 视觉质感与多条连续工作流标杆 | **顺序粘贴队列（Paste Stack / Sequential Paste）**：将多条记录按 `FIFO 顺序` / `LIFO 逆序` 入队，在表单或表格中连续一键贴出下一条；**富视觉智能卡片**：颜色值直接渲染真实色块与色值互转，代码/链接/图片/文件结构化摘要。 |
| **EcoPaste**（Tauri v2 + Rust + React 19） | 开源轻量跨平台标杆 | **紧凑/舒适密度切换**；**`Space` 一键开关预览栏**；开发者确定性离线转换（JSON 美化/压缩、URL 编解码、Base64 编解码、Unix 时间戳可读化）；**系统级隐私合规**：严格尊重 Windows 密码管理器剪贴板排除格式（`ExcludeClipboardContentFromMonitorProcessing`、`CanIncludeInClipboardHistory = 0`），外网链接预览默认关闭（Opt-in）。 |
| **Microsoft PowerToys Advanced Paste** | Windows 原生效率增强 | **0ms 本地确定性转换 vs. 可选 AI 工坊清晰分层**：清理空白/空行、去重排序、命名风格转换（`camelCase` / `snake_case` / `kebab-case` / `UPPER` / `lower` / `Title Case`）、信息提取（URL/邮箱/数字）、Markdown 包装全部本地 0ms 完成，不依赖大模型延迟。 |
| **PixPin / Snipaste** | Windows 桌面贴图效率标杆 | **屏幕贴图置顶（Pin-to-Screen）**：任意图片、截图或文本/代码记录可按 `Ctrl+T` 弹出为无边框置顶悬浮参考窗（支持拖拽、透明度调节、一键复制、`Esc`/双击关闭），解决跨窗口对照填表、写代码痛点。 |

### 架构路线判断
- 行业新项目普遍采用 Tauri v2 + Rust 以压低空闲内存与安装包体积（~15–30 MB 内存、<10 MB 安装包），但 Clipchan 已有成熟的 **Electron 37 + React 18 + better-sqlite3 (WAL) + C# 原生助手 + 1670+ 单测** 底座。
- **v2.0.0 务实决策**：保留 Electron + React + SQLite + C# 助手核心底座，避免无收益的跨栈重写；把全部研发火力集中在**零摩擦粘贴闭环修复、Master–Detail 高密度现代 UI 换血、0ms 智能识别与转换引擎、顺序粘贴队列、屏幕贴图置顶与隐私默认收紧**六大用户体感最强的升级上。

---

## 二、当前 Clipchan (`main` `7cc0d91` / `v1.2.1`) 代码级病灶清单

### 2.1 核心粘贴闭环 9 处硬伤（源码实锤）

| 编号 | 严重度 | 源码位置 | 根因与用户痛点 | v2.0.0 目标修复 |
| --- | --- | --- | --- | --- |
| **B1** | Major | `packages/core/src/ui/App.tsx`、`packages/desktop/electron/main.ts` | `Ctrl+\`` 唤起仅做 `win.show()/win.focus()`，没有向渲染层发送聚焦事件，用户唤起后直接打字不会进入搜索框。 | 主进程新增 `EV.panelShown`（`app:shown`），渲染层监听后在 `list` 视图立即 `focus() + select()` 搜索框。 |
| **B2** | Blocker | `packages/core/src/ui/keymap.ts` | `Delete` 判定排在 `inSearch` 之前，在搜索框按 `Delete` 删字会误删剪贴板记录；`inSearch` 把 `Enter` 吞为 `'none'`；`inEditable` 非搜索框场景（设置/片段文本框）按 `Enter`/`Delete` 仍会触发粘贴或删记录。 | 重排 `resolveKey`：非搜索可编辑元素（`inEditable && !inSearch`）只放行 `Escape` 与 `Ctrl+F`；搜索框内放行 `Enter`、`Ctrl+Shift+Enter`、`↑/↓`、`Ctrl+K`、`Ctrl+\` 且普通 `Delete` 交给输入框删字（`Ctrl+Delete` 才触发清空未收藏）。 |
| **B3** | Blocker | `packages/core/src/state/store.ts` | 搜索防抖 `QUERY_DEBOUNCE_MS = 300`，用户打完词立刻按 `↓` 或 `Enter`，`items` 仍是筛选前旧列表，静默把错记录贴进目标文档。 | `store.ts` 增加 `queryPending` 与 `flushQuery()`：执行 `Enter` / `Ctrl+Shift+Enter` / `moveSelection` 前若防抖未落地，立即取消定时器并 `await load()` 后再行动。 |
| **B4** | Major | `packages/core/src/state/store.ts` | `load()` 只保留 `kept` 旧选中项，首次加载或换关键词搜索后零高亮，用户看不出 `Enter` 会贴哪一条。 | `load()` 完成后若结果非空且 `kept` 为空，默认自动选中第一条；键盘移动后 `scrollIntoView({ block: 'nearest' })`。 |
| **B5** | Blocker | `packages/core/src/ui/App.tsx`、`packages/core/src/state/store.ts` | 粘贴成功后 `900×620` 主面板不隐藏，挡住目标窗口；失败（如管理员窗口 `elevated`）时 toast 画在后台面板里不可见。 | 粘贴成败分流：成功且未处于 Paste Stack 驻留态时自动调 `app.hide()`；失败/降级时面板保持前台，并在列表顶部展示醒目可关闭错误横幅（含重试/关闭）。 |
| **B6** | Major | `packages/desktop/electron/main.ts` | `onActivate` / `onWidget` 无可见性判断，再按一次热键不会隐藏面板，与同类工具及手册口径矛盾。 | 若面板已可见且处于同模式，直接隐藏；否则显示并发送 `EV.panelShown`。 |
| **B7** | Major | `packages/desktop/electron/frosted.ts`、`packages/desktop/electron/windows.ts` | `positionFor` 只要 `remembered` 落在任意显示器就忽略当前鼠标所在显示器；`applyMode('main')` 强制 `setSize(900, 620)` 覆盖用户缩放尺寸；`lastMainRect` 仅在切小组件时写入。 | `remembered` 仅在中心点与当前鼠标显示器同屏时复用，并保留用户缩放尺寸（夹在 `MAIN_MIN`..`MAIN_MAX` 内）；监听 `moved`/`resized` 实时更新 `lastMainRect`。 |
| **B8** | Major | `packages/desktop/electron/target-tracker.ts`、`packages/core/src/ui/App.tsx` | `consume()` 同时清空 `pending` 与 `lastForeignHwnd`，同一窗口连续粘贴第 3 次及顺序粘贴队列必然断链；无 `pastingId` 防重入锁；全局键盘缺 IME `isComposing` / `keyCode === 229` 保护。 | `captureTarget` 同步更新两槽位，`consume()` 只清 `pending` 保留 `lastForeignHwnd`；渲染层增加 `pastingId` 锁与 IME 组合态早退。 |
| **B9** | Major | `packages/desktop/electron/watcher.ts`、`packages/desktop/electron/main.ts` | 复制公网链接默认无条件后台发 GET；未检测 Windows 密码管理器排除剪贴板格式；`--smoke` 在 `enforceSingleInstance` 之后才切临时 `userData`，导致客户端已运行时冒烟测试被拦截。 | 新增 `urlPreviewEnabled` 设置（默认 `false`）；新增 `hasPrivacyExclusionFormat` 检查系统格式名并跳过落库；`SMOKE` 模式启动时先切临时 `userData` 并绕过单实例锁冲突。 |

### 2.2 UI 与产品体验短板

1. **视觉陈旧、密度过低**：现行 `tokens.css` 采用浑浊泥棕（`#1E1813` / `#2A221B`）搭配 `16px` 大圆角双层边框卡片，`900×620` 首屏只能展示 ~4.5 条记录，且浅色 `text-3` 对比度仅 `2.61:1`。
2. **侧栏信息架构混乱**：`Sidebar.tsx` 将 6 个类型筛选与 5 个独立功能视图共 11 个图标平铺在 `64px` 侧栏里，用户难以分辨「筛选」与「工作区」。
3. **工具栏标注不一与隐藏报错**：4 个布局按钮无文字，紧邻的「词云」「小组件」却有文字；搜索语法错误仅藏在 `13px` 图标 `title` 属性里，不悬停不可见。
4. **缺少高价值核心能力**：
   - 无右侧实时预览检查器（Master–Detail）；
   - 无 `Ctrl+K` 命令动作面板；
   - 无智能内容识别（色块 / JSON / Unix 时间戳 / URL 参数 / Base64 / 字词行数）；
   - 无本地 0ms 确定性转换工具箱；
   - 无顺序粘贴队列（Paste Stack）；
   - 无屏幕贴图置顶（Pin-to-Screen）；
   - 片段库缺少展开变量后直接贴回原窗口且与历史卡片点击语义不一致。
5. **文档口径不一致**：`README.md` 声称「点一下写剪贴板，双击直接粘回」，实际代码与状态栏为「单击选中 · 双击粘贴」。

---

## 三、Clipchan v2.0.0 整体升级蓝图

1. **设计系统升级（Modern Slate 默认 + Warm Paper 可选）**
   - 默认冷灰黑曜石深色（`#0D1017` / `#151923` / `#1D2331` + `#38BDF8` 主色）与纯净冷白浅色（`#F4F6F9` / `#FFFFFF` / `#EEF2F6` + `#2563EB` 主色）；保留可切换 `paper` 暖纸预设；核心文字与按钮对比度达到 WCAG AA（≥ 4.5:1）。
   - 收紧圆角与层级（卡片 `10px`、按钮/输入框 `8px`），引入 `compact`（默认，一屏 8–10 条）/ `comfortable` 双密度。
2. **新一代工作台布局**
   - 精简左侧目的地导航（`72px`：历史 / 收藏 / 片段 / AI 工坊；底部：整理 / 回收站 / 设置 + 主题预设切换）。
   - 历史视图顶部双行紧凑栏：搜索框（下挂可见语法错误行 + 可点击速查面板）+ `Ctrl+K 动作` + `顺序队列` + `密度` + `布局` + `预览栏` + `小组件`；第二行为类型筛选分段条与一键 `重置筛选`。
   - 右侧默认开启 `InspectorPane` 实时智能检查器（`Space` / `Ctrl+\` 秒开关）。
3. **三大纯逻辑核心引擎（`@clipchan/core`）**
   - `smartDetect`：颜色、JSON、Unix 时间戳、URL 参数、Base64 与文本统计；
   - `transforms`：20+ 种 0ms 本地确定性转换与信息提取；
   - `pasteStack`：`FIFO`/`LIFO` 顺序粘贴队列状态机。
4. **桌面原生增强（`packages/desktop`）**
   - `pin-window.ts` 无边框置顶贴图多窗口引擎（最多 12 个悬浮窗，透明度 100%/75%/50%、复制、缩放、`Esc`/双击关闭）；
   - `snippets:paste` 变量展开直贴通道；
   - `EV.panelShown`、`Toggle`、多屏鼠标跟随、连续粘贴目标保留、隐私排除格式合规、`urlPreviewEnabled` 默认关闭与 `--smoke` 隔离。

---

## 四、团队分工与质量门禁

- **Wave 1A (`GPT-1`)**：产品 PRD、跨端契约、`db.ts` 设置白名单、`preload` / `adapter` 桩同步、`smartDetect` / `transforms` / `pasteStack` 引擎与单测。
- **Wave 1B (`GPT-2`)**：Modern Slate + Paper 双预设 `tokens.css`、Tailwind 配置、徽章升级、`InspectorPane` / `ActionPalette` / `PasteStackBar` 独立组件与对比度/逻辑单测。
- **Wave 2A (`GPT-3`)**：主进程 Toggle、多屏尺寸记忆、连续粘贴目标保持、`pin-window` 引擎、`snippets:paste`、隐私格式跳过、链接预览门控与 `--smoke` 隔离。
- **Wave 2B (`GPT-4`)**：`store.ts`（`flushQuery` / 默认首选 / 队列 / 分流）、`keymap.ts`（搜索框与输入框彻底隔离 + 新快捷键）、`App.tsx` / `Sidebar` / `ClipCard` / `SettingsView` / `SnippetViewCard` / 全量接线与回归测试。
- **Wave 3 (`dsh` — `group/deepseek`)**：统一升版 `2.0.0`、编写 `docs/release-notes-2.0.0.md`、更新 `README.md`、全量门禁校验、Windows NSIS + Portable 打包、校验 SHA-256 / `latest.yml`、Git 提交打标 `v2.0.0` 并通过 `gh release create` 上传 4 个 Release 资产。
