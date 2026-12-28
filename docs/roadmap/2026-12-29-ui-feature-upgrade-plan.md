# Clipchan 剪贴板酱 UI 与功能升级计划

2026-12-29 · Stage 1 规划 · Windows 桌面端 · 以本地 HEAD `7cc0d91` 加现有未提交改动为准。行号指本次工作区，改动后按同段符号定位。文中的数值目标、操作示例和验证命令供后续执行。

## 1. 结论与优先级矩阵

**最值得做的是让用户在贴出之前认准那一条，并且能决定复制链接时是否联网。** 主面板先让人缩小范围、看清来源、原地核对，再贴回。设置页直接找到控制这些行为的选项。前五项是同日开发的主线，第六项可以单独撤下。建议四包并行开发，候选版通过实机验证后再定发布日。

| 顺位 | 升级项与预期效果 | 用户感知价值 | 改动风险及主要反例 | 共享类型 / 主进程 | 建议归属 |
| --- | --- | --- | --- | --- | --- |
| 1 · P0 | 链接预览默认关闭，用户能决定是否访问目标网站 | 高，覆盖新装与升级用户 | 中，关闭后旧请求仍可能返回 | 是 / 是 | 本轮 D，发布前必验 |
| 2 · P0 | 搜索下方七类筛选，含文件，活动条件可见且一次清除 | 高，减少来回切页 | 中，重复请求、筛空误当空库 | 否 / 否 | 本轮 B |
| 3 · P0 | 提高对比度，普通卡片一行看清来源与时间 | 高，区分相似内容 | 低到中，窄列挤压、深浅主题漂移 | 否 / 否 | 本轮 A |
| 4 · P0 | 单选后按 Space 核对全文或原图，Esc 回原处 | 高，少开一次菜单 | 中，输入法误触、缺图误显示为空文本 | 否 / 否 | 本轮 C |
| 5 · P1 | 设置页六组索引与关键词定位，保住表单草稿 | 中高，找隐私、OCR、导出更快 | 低，隐藏表单可能丢草稿 | 否 / 否 | 本轮 D |
| 6 · P1 | 优化原文框 Ctrl+Enter，助手明确发送范围和处理状态 | 中，减少鼠标往返 | 中，误发或重复计费 | 否 / 否 | 本轮 C，独立验收 |
| P2 | 常驻双栏、重排所有工具、自由组合收藏与类型、AI 常用补充指令 | 待对照试用 | 中高，挤占小窗、扩大查询和草稿语义 | 部分需要 | 暂缓，见 §2.4、§3.6 |

**沿用的基线。** `docs/roadmap/README.md` L160–213 的 B 方案是对照方向，旧稿的单选位移和静态稿行数不能当成本版实测。按 L252–269 比较新旧任务，先保正确性。下列能力已有，不重复做。

- `packages/core/src/ui/keymap.ts` L76–105、L127–155 已有 IME、浮层、非列表、输入和提交保护。`packages/core/src/state/store.ts` L49–51、L421–434、L553–568、L589–648 已有 120 ms 防抖、请求失效、失败处理和清空确认失效。搜索组件注释中的 300 ms 已过时。
- `packages/core/src/ui/visibleOrder.ts` L5–21、`packages/core/src/state/store.ts` L705–715、L1039–1052 已统一键盘次序。`packages/core/src/ui/ClipCard.tsx` L51–54、L82–92 有就近滚动和记录 ID。`packages/core/src/ui/batchBar.ts` L14–35 已隐藏单选批量栏。保留单击选中、双击贴回、文件批贴限制与真实写入结果。
- `packages/core/src/ui/toastText.ts` L41–53、L95–103 与 `packages/core/src/ui/SettingsView.tsx` L819–873 已说明清理范围和永久移除风险。保留撤销和二次确认。`packages/core/src/ui/optimizeView.ts` L27–33 已默认 `poteto`。既有思维透镜、脱敏修复和下载版说明均作回归项。

## 2. UI 升级方案

### 2.1 保留水彩图标、暖纸与夜间主题，先修真实可读性

`packages/core/src/ui/EmptyState.tsx` L40–50 和 `packages/core/src/ui/assets.ts` L8 继续使用 `assets/icon.png`，安装包沿用 `build/icon.ico`。`packages/desktop/tailwind.config.js` L13–35、L51–58 把 `ink-3` 映射到 `--cc-text-3`，`tight` 为 8 px，`snug` 为 12 px。真实令牌在 `packages/core/src/theme/tokens.css` L16–45、L78–110、L120–150，深色和跟随系统的深色块需同步。浅色主色 `#446971`、深色主色 `#7FA8B0` 与表面色保留。

下表按 CSS 实值用 Node 复算。每格为「当前 → 建议」对比度，保留两位小数。背景依次对应 `surface`、`surface-2`、`primary-soft`、`accent-soft`。

| 主题与字色 | 卡片底 | 次表面 | 主色浅底 | 警示浅底 |
| --- | ---: | ---: | ---: | ---: |
| 浅色底值 | #FFFDF8 | #F7F1E6 | #E4EEF0 | #F3E0DC |
| 浅 `text-3`  #B49A85 → #6E6054 | 2.61 → 5.96 | 2.36 → 5.39 | 2.25 → 5.13 | 2.09 → 4.76 |
| 浅 `text-2`  #8C6450 → #755140 | 5.10 → 6.87 | 4.61 → 6.21 | 4.39 → 5.91 | 4.07 → 5.49 |
| 深色底值 | #2A221B | #352B22 | #26363A | #3A241F |
| 深 `text-3`  #8E7C6B → #B4A18F | 3.91 → 6.28 | 3.45 → 5.55 | 3.14 → 5.05 | 3.61 → 5.81 |
| 深 `text-2`  #C4B2A0 保留 | 7.61 | 6.73 | 6.12 | 7.04 |

计算依据沿用路线图 §10 的普通文字目标。sRGB 每通道先除以 255 得 `c`，`c ≤ 0.04045` 取 `c / 12.92`，否则取 `((c + 0.055) / 1.055) ** 2.4`。线性亮度 `L = 0.2126R + 0.7152G + 0.0722B`，对比度为 `(较亮 L + 0.05) / (较暗 L + 0.05)`。用未舍入值验收 ≥ 4.5∶1。浅色二级同步加深才能保持层级。正文 `#3C2814`、`#F5EDE1` 在卡片底分别为 13.72、13.46。`packages/core/src/theme/tokens.css` L188–192 的玻璃回退有透明度和内阴影，表格只证明实色组合。筛选和底栏用实色底，透底内容另以黑白桌面实测。

| 现状证据 | 具体调整与验收 | 局部回退 |
| --- | --- | --- |
| `packages/core/src/ui/ClipCard.tsx` L115–126、L142–175、L178–214。正文 13 px，代码 12 px，元信息 11 px。两个 14 px 图标加两侧 3 px，热区仅 20 px，未激活时不透明度为 60% | 单行短卡以正文 14/20、代码等宽 13/20、元信息 12/16 px 为基准。上下各 6 px，间隔 4 px，两条 1 px 边框约 54 px。长文仍最多两行，图片保留 64 px 缩略图。紧凑按钮 ≥24×24，取消常态低透明度，星标用填充和描边区分，选中环不占高度 | 先还原间距和行高，保留清晰字色与图标 |
| `packages/core/src/ui/badges.ts` L22–58、`packages/core/src/theme/tokens.css` L258–268。浅色图片徽章 `#DCB4A0` 压在 `#F6E3DA` 仅 1.53，深色代码徽章仅 2.93。深色 `accent` 压在 `accent-soft` 仅 2.98 | 保留徽章图形和底色，弱前景换 `ink-2`。命中词用 `ink` 加粗配原底色，卡片与查看器一致。代码高亮的低对比前景用 `primary`、`ink-2` 或 `ink`。警告、降级和幽灵倒计时用 `danger` 配文字，不改实底危险按钮 | 单独撤销局部高亮映射，必要时降为纯正文，保留可读的命中标记 |
| `packages/core/src/theme/tokens.css` L197–219 已有 2 px 主色焦点环、2 px 外移。`packages/core/src/ui/TitleBar.tsx` L42–85 的窗口按钮为 24 px。`packages/core/src/ui/SearchBar.tsx` L42–99 的帮助和清除约 17 px。`packages/core/src/ui/SettingsView.tsx` L134–153 的设置开关 为 36×20 | 保留拖动与 `cc-no-drag` 边界，保留全局焦点环，输入框补 `focus-within` 可见描边。常用控件 ≥32×32，紧凑控件 ≥24×24，开关扩大外层点击区。Tab 焦点和选中行可同时辨认，滚动容器不裁环 | 仅恢复受挤压处的尺寸，保留可访问名称和焦点 |

### 2.2 让列表稳定，给检索和核对让位

按 `packages/desktop/electron/windows.ts` L24–30 的 900×620 与 720×480 验收。默认窗口建议如下，内容为合成示例。

```text
剪贴板酱                                      幽灵模式 · 剩余 5 分钟
历史  [ 搜索剪贴板…                         × ]   四种布局   词云   小组件
收藏    全部  收藏  文本  链接  代码  图片  文件       项目 A ×   清除条件
片段    T   设计评审定在周四，附修订稿                      优化   ☆
整理        Code · 3 分钟前
…       T   设计评审定在周五，等对方确认                    优化   ★
            未知来源 · 昨天 16:20
设置    共 24 条    Space 预览    双击粘贴          复制   贴回   右键更多   设置
```

- `packages/core/src/ui/Sidebar.tsx` L33–40、L75–135 渲染六类加五个工具。候选布局保留历史、收藏、片段、整理和优化、回收站、设置，类型移到搜索下。侧栏收藏是跨页面的快捷入口，与筛选条共用同一个 `kind`。保留 `NAV_ITEMS` 导出和旧侧栏渲染作为回退，旧侧栏补“文件”，高度不足时允许导航区滚动。`packages/core/src/ui/App.tsx` L1179–1270 原有四种布局、词云、小组件和标签/文件夹条件继续可达。七类按钮和活动条件合并为一行，超宽时滚动条件区，清除按钮固定。保留现有高级语法速查和解析报错。
- `packages/core/src/ui/App.tsx` L1287–1361 已有批量栏和底部总数。底栏保持约 40 px，左侧保留筛选后 `total`，仅 `searchPending` 时显示“正在搜索”，失败时显示“刷新失败”。右侧预留固定宽度，只有就绪且单选时开放“复制”和“贴回”，复用 `copyItem`、`paste`，保留设置入口。关闭自动贴回时只显示“复制”。窄窗先隐藏长帮助。多选沿用批量栏。`packages/core/src/ui/Toast.tsx` L84–103 支持传 `className`，主列表提示上移避让操作区。
- 零回退风险是验收目标。相同合成短文本、无提示条、100% 缩放下，两种窗口的完整行数不低于现版同条件实测，单选前后首行位移 ≤1 px。`packages/core/src/ui/masonry.ts` L4–22 以 220 px 为最小列宽，窄列优先保正文和时间，来源可省略显示并提供完整可访问名称。特长条目和图片不强压等高。未过门槛时仅撤候选布局接线，保留字色改进和旧布局选择。

候选布局成为默认项的条件沿用 `docs/roadmap/README.md` L238–256。对照现版与候选版，用同一套可靠性修复和等难样本。8 人交叉试用，T1 相似通知找回至少 23/24 成功，先取每人三次用时中位数，再比较两版的八人中位数，目标缩短至少 20%，熟练用户 T1、T2 变慢不超过 10%。样本不足或未达标时保留旧布局为默认，文件筛选仍可从侧栏使用。

### 2.3 设置与内容处理

设置页顶部放“搜索设置”和可滚动的分组索引，正文保持原区块及顺序。`packages/core/src/ui/SettingsView.tsx` L404–1066 实有 12 个 `Section`，以下六组只负责定位。重用原滚动容器，标题用稳定 ID，跳转后聚焦标题并留出顶栏高度。

| 索引组 | 对应区块与起始行 | 可搜别名举例 |
| --- | --- | --- |
| 常规与快捷键 | 快捷键 405、小组件 526 | 热键、开机、唤起、自动粘贴 |
| 外观与显示 | 外观 466 | 深色、主题 |
| 记录与隐私 | 历史 488、排除的应用 562，新增开关放在该节并改名“记录与隐私” | 预算、排除、链接、联网 |
| 内容处理 | AI 模型 635、AI 自定义动作 708、文字识别 771、拼接 792 | 模型、OCR、语言包、分隔符 |
| 数据与恢复 | 数据 819，幽灵模式在 908 | 备份、回收站、导出、暂停、幽灵 |
| 更新与帮助 | 版本与更新 1028、关于 1045 | 更新、版本、隐私说明 |

优化与助手把实际接收方和发送范围放到执行按钮附近。原文框明确提示 `Ctrl+Enter`，结果框继续编辑。查看器的加载、失败和只读态分别提示，关闭时回到原选择。行为、反例与回退见 §3。

### 2.4 Non-goals

保留 Electron、React、SQLite、现有水彩资产、`data-theme`、`content-visibility` 与减少动效偏好。不换库、不加虚拟滚动、常驻双栏、新 UI 库、账号、云同步、遥测、移动端功能或新模型协议。不覆盖四种布局偏好、用户热键、Alt+C 和原有粘贴策略。多条件收藏、来源筛选需要新的查询契约，在 `KindFilter` 单选模型上暂缓。大众试用前不把静态稿 8 行或 6 行写成提速承诺。

## 3. 六项功能的行为、反例与回退

### 3.1 链接预览需主动开启

**证据。** `packages/core/src/types.ts` L184–227 无此设置。`packages/desktop/electron/main.ts` L628–642 在 `recordText` 新增且非 `touched` 时调用 `prefetchUrlPreview`，L1601–1627 取全文、归一化、查缓存、异步请求、回写并广播。入口没有设置检查，也没检查记录类型。`packages/core/src/logic/urlPreview.ts` L78–121 能给无协议输入补 HTTPS，L238–267 的 `shouldFetchUrl` 只做字符串规则判断。`packages/desktop/electron/url-meta.ts` L64–124 会请求页面，图标只组装地址，`packages/core/src/ui/ClipCard.tsx` L167–174 只读缓存域名和标题。不能把现状描述为“每条链接都请求图标”或“绝不联网”。

**实现。** 设置文案用“允许为新复制的链接联网获取标题”，说明“默认关闭。开启后会访问链接所在网站，可能带上路径和查询参数。关闭不清除已有本地缓存。”新装、旧库缺键、非法值和设置不可用均关闭。升级变化通过该行与发布说明告知，不增加弹窗状态。仅用户显式打开时允许后续新记录，绝不回扫历史。

1. 主进程先检查 `rt.settings?.urlPreviewEnabled === true`，再读行。仅活动的 `link`、明确带 HTTP 或 HTTPS 的地址进入已有校验，保守跳过纯文本域名、`www.` 简写、含用户信息的地址和其他协议。`packages/core/src/logic/classify.ts` L28–32、L61–69 也会将部分简写与 FTP 归为链接，故不能仅凭类型放行。使用现有超时和私网字面量过滤，请求拒绝自动跟随重定向，日志只记错误类别。
2. `packages/desktop/electron/db.ts` L60–66、L1305–1326 设置了 7 天的过期阈值，当前展示按原始内容查缓存。保持本地缓存可读，键与抓取归一化一致，原键兼容回查。开启前后均不为图标新增网络资源。只在设置落库确认后显示生效状态，写失败明确恢复旧值，保存期间防连点。
3. `packages/desktop/electron/main.ts` L1129–1164 保存后立即更新 `rt.settings`，关闭时使当前请求批次失效并中止在途请求。请求结束再次核对开关、批次和记录存在且未软删，才写缓存、广播。对“开→关→开”也丢弃上一批响应。已经发出的请求无法撤回。

**验收与回退。** 用注入的 `fetchImpl` 计数，开关关闭时复制、重启、搜索、翻页和切换布局的标题与图标请求均为 0。开启后合格新记录且无新鲜缓存恰好 1 次，重复命中、无效地址、受阻私网样本均为 0，重定向和超时后无追加请求。关闭后迟到响应写入和预览刷新均为 0，普通记录仍能保存。若无法保证停用后零新增请求，直接禁用主进程预取入口并隐藏开关，保留现有库和缓存，禁止回到无条件预取。

### 3.2 七类筛选与一次清除

**证据。** `packages/core/src/types.ts` L15–44 和 `packages/desktop/electron/db.ts` L782–813、L839–861 已支持文件、收藏、组合文本、标签和文件夹。`packages/core/src/ui/badges.ts` L53–57、L75–92 已有文件徽章及空态。`packages/core/src/ui/organizeView.ts` L187–205 已有 `filterChips`。`packages/core/src/ui/App.tsx` L1259–1268 的清除会先后触发两个 setter，各自 `load()`。

**实现。** 固定顺序为全部、收藏、文本、链接、代码、图片、文件，对应 `all`、`favorite`、`text-group`、`link`、`code`、`image`、`files`。使用带 `aria-pressed` 的原生按钮。类型互斥，文本继续含路径和数字。“全部”只撤类型，搜索框 × 只清 `q`，单个标签或文件夹 × 只撤自身。“清除条件”一次写入 `kind='all'`、`q=''`、`searchErrors=[]`、`tagFilter=[]`、`folderFilter=undefined`，保留布局。`null` 仍表示“未归类”，`undefined` 才表示不限。保留 `packages/core/src/ui/searchHints.ts` L13–23、L63–77 的高级语法。

新增 store 动作 `clearFilters()`，所有条件已清空时直接返回，否则一次 `set` 合并 `invalidateSearch()` 后仅 `load()` 一次。`packages/core/src/state/store.ts` L386–398、L589–619 已统一查询与取消防抖。普通查询的一次加载含 `list + count`，表达式沿用 `searchPage`。`packages/core/src/ui/ListPanel.tsx` L98–104、L145–149 的回顶及空态需感知标签、文件夹。`total` 为筛选结果数，不能据此把筛空判成新用户。

**验收与回退。** 以含路径、数字和文件的合成记录，逐类核对结果、总数和第二页。输入后 120 ms 内切到文件再清除，旧结果不能覆盖，清除只刷新一轮，无多余定时请求。带条件的零结果提供清除入口，不出现首次教程。回退时用旧侧栏和原标签条，禁用新筛选行，保留已有搜索保护。

### 3.3 来源和近期时间

**证据。** `packages/core/src/types.ts` L70–96 已有 `sourceApp?` 和 `createdAt`。`packages/desktop/electron/db.ts` L627–670 投影来源，L1512 的 `touch` 会更新排序时间。`packages/desktop/electron/recorder.ts` L162–172 表明重复命中保留原来源。`packages/core/src/ui/sourceGroups.ts` L14–22 已有 `sourceLabel` 去除末尾扩展名和“未知来源”兜底，`packages/core/src/ui/util.ts` L15–28 的 `formatTime` 已有时分、昨天和跨年短日期。

**实现。** 普通卡片显示“Code · 3 分钟前”，两者分别表示记录来源与列表时间，避免写成“3 分钟前从 Code 复制”。拼接记录仅标一次“拼接”。按来源布局已有组头，省掉逐行重复来源。异常路径只显示末段，不展示目录。尺寸和缓存域名按剩余宽度截断。`formatCardAge(ts, now)` 在 0–59 秒显示“刚刚”，1–59 分钟向下取整，其余或未来时间用 `formatTime`，无效值显示“时间未知”。精确本地日期时间供悬停和读屏。只刷新时间子组件，全列表共用一个分钟时钟，重新聚焦立即校时，卸载清理。小组件及回收站继续调用原函数。

**验收与回退。** 相似正文的不同来源可辨，未知来源不猜测。校验 59/60 秒、59/60 分钟、跨日跨年、系统时间回拨和长文件名。200 项只存在一个共享时钟，不重复执行代码高亮。无法稳定满足行数或耗时时，先撤时钟回原时间，再按需关闭行内来源，不改持久数据。

### 3.4 Space 预览与焦点恢复

**证据。** `packages/core/src/ui/App.tsx` L368–409、L591–618、L733–735、L1502–1515 已有键盘分发、右键查看和 `TextViewer`。`packages/core/src/ui/viewer.ts` L15–25 将有摘要的非图片归为文本。`packages/desktop/electron/db.ts` L1639–1647 的文件内容只是描述。`packages/desktop/electron/main.ts` L903–909 在原图缺失时返回空串，`packages/core/src/ui/TextViewer.tsx` L67–98、L148–170 当前用非空 URL 判定图片，可能误入文本态。

**实现。** 新候选函数先确认仅选中一个当前结果，存在、非 `files` 且 `viewerKindOf` 可查看。列表模式、搜索就绪、无浮层、无修饰键且非重复的 `event.key === ' '` 才返回 `{ type: 'preview', id }`。在输入框、搜索框、可编辑节点、按钮、链接、选择器、菜单、IME 组合或键码 229 下返回 `none`，只为有效动作阻止默认事件。瀑布流按已选 ID 核对，不分配数字编号。沿用全文和本地图片协议，打开不写剪贴板、不贴回、不联网。

打开后聚焦有名称的对话框，Tab 留在内部。Esc 由查看器单独处理并尊重 IME。关闭时仅在原列表仍有效时用 `focus({ preventScroll: true })` 返回列表滚动容器，保留选择、查询与滚动位置。异步结果按打开序号和 ID 匹配，关闭即失效。显式传入图片模式，空 URL、异常或破图统一显示“原图不可用”，不出现文本编辑按钮。取全文失败只展示标注为“仅预览”的摘要，隐藏“复制全文”和编辑入口。

**验收与回退。** 测“搜索 → ↓ → Space → Esc → Enter”，关闭前粘贴 0 次，最后命中原 ID 仅 1 次。多选、文件、空选、旧结果、按住空格与各控件无误触。快速关开同一条也不串内容。回退只撤键位和提示，保留右键查看与缺图提示。

### 3.5 设置分组与搜索

`packages/core/src/ui/SettingsView.tsx` L83–99、L327–365、L635–769 的输入、编辑与清空确认均有本地状态。关键词只匹配静态分组名、标题和别名，去首尾空格并忽略英文大小写。**过滤顶部索引，保留下方表单挂载。** 空词恢复六组，选组后列出对应区块按钮。输入关键词显示命中区块和数量，非组合输入时按 Enter 到首个命中，零命中给出“清除搜索”。非组合输入且有词时 Esc 仅清设置搜索并阻止冒泡。跳转或改词先取消 `pendingClear`。不用历史搜索的 `data-cc-search`，不检索密钥、服务地址和用户输入，不触发 IPC。

验收时键入 `ocr`、链接、导出、热键、幽灵，直接到相应标题。添加模型或编辑自定义动作途中跳走再回，内容仍在。清空确认不能因跳回而复用。回退时撤索引和锚点，保留隐私开关及原有长页。

### 3.6 优化面板快捷执行与助手状态

`packages/core/src/ui/OptimizeViewCard.tsx` L178–204、L239–315、L438–476、L510–519 已有草稿、流式请求 ID、停止和结果编辑，原文框缺快捷提交。仅在原文框本地响应 Ctrl+Enter，不注册全局热键。与按钮、重试共用 `run()`、`canRun`，用 `activeRequest.current` 在发起请求前同步防重入。禁用重复键、IME、229、额外修饰键、历史抽屉打开、无模型或场景、空白输入与运行中提交。普通 Enter 换行，结果编辑区永不提交。保留默认 `poteto`、标准选择和 `takeDraft`。新记录不得静默提交上条草稿，跨来源时优先展示新原文并保留原草稿的显式恢复机会。

`packages/core/src/ui/AssistViewCard.tsx` L145–166、L201–225、L294–334 只展示原文摘要却传 `source` 全文，运行中禁用的按钮写着“停止”。`packages/desktop/electron/ai.ts` L328–350、L392–409 可中断优化请求，助手未接同一取消机制。两处执行前展示服务名、模型和发送范围。服务地址仅显示主机，无法解析时提示检查配置，不回显原始地址。助手改为禁用的“处理中…”与可读状态，保留现有额外要求、自定义动作和错误重试。

验收用假服务统计，单按一次最多一个请求，普通输入、切页和上述受保护场景 0 次。停止优化后迟到增量不回填。助手不承诺取消。回退只撤局部快捷键并保留准确状态。常用补充指令暂缓，`packages/core/src/types.ts` L386–396 和主进程虽支持 `extra`，`packages/core/src/ui/optimizeView.ts` L131–179 的草稿和 `packages/core/src/ui/OptimizeViewCard.tsx` L368–379 的历史回填尚无该字段，先避免隐含指令跨记录。

## 4. Stage 2 并行 GPT 开发拆解

**四包共 42 个互不重叠的可写文件，另留 1 个串行汇合文件。** 以下“专属文件”是完整写入白名单，均已有，含测试。引用及验证命令读取其他文件不授予写权限。各包仅修改自己的增量，保留工作区已有改动。单测在仓库根目录执行。`vitest.config.ts` L3–11 使用 Node，纯函数和注入替身用 Vitest，焦点、滚动、键盘事件及网络实测单列，不能用字符串快照替代。

### 4.1 共享前置与接口约定

- 协调者先派 D 同步 `packages/core/src/types.ts` L184–227 与 `packages/desktop/electron/db.ts` L993–1011。`Settings` 仅新增必填 `urlPreviewEnabled: boolean`，`DEFAULT_SETTINGS` 为 `false`，`sanitizeSettings` 只接受 `input.urlPreviewEnabled === true`。两处同一批完成，避免必填字段出现半成品。D 全程独占这两处，协调者只调度。A/B/C 可立即做各自界面，B 的新设置回滚测试等该字段就位再跑。
- `packages/desktop/electron/db.ts` L1886–1899、L2359–2374 现有键值表和逐项载入已足够。沿用 `packages/core/src/types.ts` L609–612 的 `settings.get`、`settings.set` 和 `settings.onChanged`。无需新表、迁移、频道、预加载桥、`KindFilter`、`ClipItemDTO` 或 `OptimizeRequest` 字段。
- 预先约定 B 的 `QuickFilterBar`、`clearFilters()`、`listRef` 和 C 的 `previewTargetId`、`preview` 动作、查看器 `kind` 与 `partial` 参数。新组件参数保留兼容默认值。D 负责设置开关与真实请求行为，B 只管通用 store。各包不改统一导出文件，汇合时直接从对应模块导入。
- 同日安排建议先完成接口和失败用例，然后四包独立完成相应 UI 与测试，最后预留一轮联合回归。优先保障前五项，若第六项影响时间或请求安全则只保留助手文案，撤下快捷发送。

### A · W-UI-Tokens-Card · 11 个文件

**专属文件**
- `packages/core/src/theme/tokens.css`
- `packages/core/src/ui/ClipCard.tsx`
- `packages/core/src/ui/SourceGroupList.tsx`
- `packages/core/src/ui/TitleBar.tsx`
- `packages/core/src/ui/Toast.tsx`
- `packages/core/src/ui/badges.ts`
- `packages/core/src/ui/badges.spec.tsx`
- `packages/core/src/ui/sourceGroups.ts`
- `packages/core/src/ui/sourceGroups.spec.ts`
- `packages/core/src/ui/timeline.ts`
- `packages/core/src/ui/timeline.spec.ts`

**改动边界。** 落地 §2.1 中的令牌、卡片、徽章、标题栏与提示颜色，以及 §3.3。其余控件由对应文件的归属包落实。来源组头已在 `packages/core/src/ui/SourceGroupList.tsx` L23–49，给卡片可选 `showSource` 默认开启，组内关闭。复用 `sourceLabel`，在 `timeline` 增加独立时间格式函数。保持组序、时间轴日界、Toast 文案、选中滚动、双击、拖出和动效偏好，不改查询、焦点分发与共享时间函数。

**必测。** 徽章测试补 `files`、有无查询的文件空态与实际 CSS 色值对比测试，路径和文件允许同色，用不同标签辨认。读取浅、深和 auto 深块，校验目标色对及两份深色值一致。来源测试覆盖合并、空值、大小写扩展名和异常长路径。时间测试注入固定 `now` 校验 §3.3 边界，不改变分组序。

```powershell
pnpm exec vitest run packages/core/src/ui/badges.spec.tsx packages/core/src/ui/sourceGroups.spec.ts packages/core/src/ui/timeline.spec.ts
```

### B · W-Filter-List · 10 个文件

**专属文件**
- `packages/core/src/ui/Sidebar.tsx`
- `packages/core/src/ui/SearchBar.tsx`
- `packages/core/src/ui/ListPanel.tsx`
- `packages/core/src/ui/EmptyState.tsx`
- `packages/core/src/ui/firstRun.ts`
- `packages/core/src/ui/firstRun.spec.ts`
- `packages/core/src/ui/organizeView.ts`
- `packages/core/src/ui/organizeView.spec.ts`
- `packages/core/src/state/store.ts`
- `packages/core/src/state/store.spec.ts`

**改动边界。** 落地 §2.2、§3.2 的组件和 store 部分。`Sidebar` 可选 `compactNav`，从同一模块导出 `QuickFilterBar`，接收 `kind`、`chips`、`canClear`、`onKind`、`onRemove`、`onClear`。`organizeView` 定义七类键与标签，并提供纯函数生成活动状态、组织条件是否存在和稳定的筛选标识，复用 `filterChips`。`ListPanel` 滚动容器接可选 `listRef`、`filterKey`、`hasOrgFilter`，配 `tabIndex={-1}` 和可访问名称。`EmptyState` 的筛空说明为可选，保持回收站和词云默认行为。`SearchBar` 只调自身热区与焦点，`packages/core/src/ui/WidgetView.tsx` L178–186 仍复用原搜索框且不显示筛选行。保持 120 ms 防抖、分页、已有错误态及原快捷键。

**必测。** 组织视图测试覆盖七类顺序、类型键唯一、互斥、三态文件夹、标签逐个移除与可清除状态。首次引导测试覆盖标签或未归类筛空。store 测试用假时钟、延迟返回与调用计数验证 `files` 查询、快速切类、清除仅一轮加载、分页、待确认失效、不留选中与设置写失败回滚。

```powershell
pnpm exec vitest run packages/core/src/state/store.spec.ts packages/core/src/ui/organizeView.spec.ts packages/core/src/ui/firstRun.spec.ts
```

### C · W-Preview-Keymap-AI · 11 个文件

**专属文件**
- `packages/core/src/ui/keymap.ts`
- `packages/core/src/ui/keymap.spec.ts`
- `packages/core/src/ui/viewer.ts`
- `packages/core/src/ui/viewer.spec.ts`
- `packages/core/src/ui/TextViewer.tsx`
- `packages/core/src/ui/OptimizeViewCard.tsx`
- `packages/core/src/ui/optimizeView.ts`
- `packages/core/src/ui/optimizeView.spec.ts`
- `packages/core/src/ui/AssistViewCard.tsx`
- `packages/core/src/ui/assistView.ts`
- `packages/core/src/ui/assistView.spec.ts`

**改动边界。** 落地 §3.4、§3.6。`viewer` 导出 `previewTargetId(items, selectedIds)` 和只读/失败判定。`KeyEventLike` 新增可选 `repeat`，`KeyContext` 新增可选 `previewId`，缺失时禁用 Space。`TextViewer` 接显式 `kind` 与 `partial`，组件管理弹窗内焦点。同步 §2.1 的命中词与 AI 状态对比度。沿用现有 `run` 和取消路径，不动后端、模型协议、历史库、全局热键注册与列表滚动容器。

**必测。** 键盘测试对 Space 做正反例表，覆盖修饰键、组合输入、交互控件、浮层、加载或失败、重复与默认行为。查看器测试覆盖无效 ID、单选、多选、文件、原图空串、只读摘要及过期响应。优化测试覆盖快捷键、同步连点、历史抽屉、不同来源草稿与旧草稿。助手测试覆盖处理中文案、全文范围、主机脱敏和未配置状态。

```powershell
pnpm exec vitest run packages/core/src/ui/keymap.spec.ts packages/core/src/ui/viewer.spec.ts packages/core/src/ui/optimizeView.spec.ts packages/core/src/ui/assistView.spec.ts
```

### D · W-Privacy-Settings · 10 个文件

**专属文件**
- `packages/core/src/types.ts`
- `packages/core/src/ui/SettingsView.tsx`
- `packages/core/src/ui/searchHints.ts`
- `packages/core/src/ui/searchHints.spec.ts`
- `packages/desktop/electron/db.ts`
- `packages/desktop/electron/db.spec.ts`
- `packages/desktop/electron/main.ts`
- `packages/desktop/electron/url-meta.ts`
- `packages/desktop/electron/url-meta.spec.ts`
- `docs/privacy.md`

**改动边界。** 先完成共享前置。按 §2.3、§3.1、§3.5 实现设置导航、隐私开关和主进程请求控制。在 `searchHints` 中隔离静态设置索引与匹配函数，不复用历史查询解析器。为开关提供独立可访问名称和保存中状态，落实 §2.1 的设置控件热区与状态文字。把可注入的预取判定、取消及迟到结果逻辑放在 `url-meta`，`main` 只传设置、读行、缓存、广播和网络实现。同步 `docs/privacy.md` L34–51 关于显式执行、完整原文、URL、缓存和图标的描述。保留原有更新、OCR、AI 触发条件的独立性，不改粘贴、数据库结构或密钥处理。

**必测。** 数据库测试覆盖新库、无键旧库、字符串假值、数字、关闭/开启跨重开、无关补丁保留值及历史不变。预取测试使用 `packages/desktop/electron/url-meta.spec.ts` L24–37 的替身，断言 §3.1 的请求数、取消信号、关闭再开启、软删后不回写和缓存命中。设置索引测试核对六组、12 个唯一锚点、别名、空词、英文大小写、无命中和清除。禁止真实联网。

```powershell
pnpm exec vitest run packages/desktop/electron/db.spec.ts packages/desktop/electron/url-meta.spec.ts packages/core/src/ui/searchHints.spec.ts
```

### 4.2 收口时只接一个文件

协调者在四包交回后，指定一名原 worker 串行接 `packages/core/src/ui/App.tsx`。该文件不属于以上并行白名单。以下按现有行号定位。

1. **布局与筛选。** L1153–1270 用一个局部、可撤的布局常量联动 `compactNav`、`QuickFilterBar` 和候选底栏。仅在主列表的整条搜索工具行下渲染，替换原条件条，保留逐项移除。侧栏先 `setView('list')`，两处选类型都走 `setKind`，清除走 `clearFilters`。L1326–1344 传入稳定的 `listRef`、`filterKey`、`hasOrgFilter`。主列表被小组件模式隐藏时不展示新入口。
2. **预览。** L151、L206–217、L368–409 及 L410–461 给常驻键盘监听传 `event.repeat`，仅在空格时从最新 `store` 求候选 ID，不捕获首次渲染的选择。分发 `preview` 时取消待确认清空并复用 `openViewer(id)`。L591–618、L1502–1515 在 `App` 内按请求序号忽略旧响应，向查看器传 `kind`、`partial`，统一关闭清理。主动关闭且主列表仍在时回焦，贴回成功或已离开窗口时不抢前台。
3. **底栏。** L492–505、L576–585、L1113–1115、L1346–1361 复用同 ID 的复制与贴回。加载、失败、多选、候选消失时禁用单条操作。仅当单选 ID 与 `previewTargetId` 一致才显示预览提示，文件仍可使用原生单条复制与贴回。L1546 只对主列表调整 Toast 偏移。保留旧设置入口、现有批量行为和设置关闭自动粘贴的语义。
4. **设置与 AI。** L1070–1073、L1365–1428 保留注入方式。让设置回调返回 store 更新的 Promise，D 将 `onUpdate` 的返回约定扩为 `void | Promise<void>`。`packages/core/src/state/store.ts` L1177–1194 捕获失败后回滚并提示，不能将 Promise 完成直接当成成功。开关等待结算再显示回读值。保持 AI 的原始传参与局部键盘处理。

**联合验收。** 一次串行运行 `pnpm typecheck`、`pnpm test`，再执行 §5 的两项构建。用 `packages/core/src/ui/visibleOrder.spec.ts` L5–38 的九条样本核对列表、时间轴、来源布局的第 2 条分别为 2、3、7，瀑布流禁用数字速贴。另用四条同关键词数据验证“输入设计 → 按 ↓ 四次到第 4 条 → Space → Esc → Enter”，测试接收窗口只收到第 4 条一次。深浅与系统主题、100%/150%/200%、减少动效、高对比度和讲述人下检查焦点、标签、Toast、底栏与小组件。记录版本、样本 ID、实际请求数、目标、截图和未验证项，仅使用合成数据。对同机热唤起和搜索分别比较 p95，较基线增长超过 10% 必须复测并解释。发生错贴、误删、重复发送或意外联网即停发，按功能回退后复测。

## 5. Stage 3 打包发布建议（供 DeepSeek 使用 gh）

### 5.1 版本与同步范围

**建议 v1.3.0。** 七类筛选、预览新入口、隐私默认值变化和设置导航都能被用户直接感知。若单独紧急交付可靠性修复，再核对 v1.2.1 是否曾私发后考虑 v1.2.2。`README.md` L106–111、L222–223 与本地标签显示公开下载基线 v1.2.0，源码 v1.2.1 尚未发布。这里未查询远端实时状态，发布人需再核对标签及版本占用。

| 文件与位置 | 后续发布动作 |
| --- | --- |
| `package.json` L4 | 工作区版本 1.2.1 → 1.3.0 |
| `packages/desktop/package.json` L3 | 桌面版本 1.2.1 → 1.3.0，决定安装包名和应用版本 |
| `packages/core/package.json` L3 | 同步 1.3.0 |
| `packages/ai/package.json` L3 | 同步 1.3.0 |
| `packages/mobile/package.json` L3 | 按仓库同版惯例只同步版本元数据，不做移动端开发或发包 |
| `packages/core/src/ui/SettingsView.tsx` L75、L1029、L1047 | D 交回后再改 `APP_VERSION`，检查更新页、关于页显示 1.3.0 |
| `README.md` L12、L21、L73、L96、L106–111、L143、L222–223 | 区分源码与已发布版，更新联网条件和操作说明。公开下载实测后再换徽章、链接、安装包名、实测体积及版本历史 |

`packages/core/src/ui/index.ts` L130–133 仅转出常量。`packages/desktop/src/main.tsx` L27 与 `packages/desktop/src/capture.tsx` L31 共用它。`packages/desktop/electron/main.ts` L1981–1984 读取 `app.getVersion()`。核对这几处一致，无需再手填。`pnpm-lock.yaml` L125 锁定 Electron 37.10.3，其中同名版本数字也可能属于第三方依赖，勿全局替换。按路线图 L283 单独评估运行时支持与原生模块兼容。

### 5.2 放行检查与实际打包链

在隔离的 Windows 发布工作区、可交互桌面上顺序执行。`package.json` L6–14 和 `packages/desktop/package.json` L8–10 的 `build` 都进入同一打包脚本，不重复调用。每一步失败先停下核实。

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build:helper
pnpm test
pnpm --filter '@clipchan/desktop' exec vite build
node scripts/build-main.mjs
pnpm smoke:main
pnpm build
```

- [ ] 发布候选源码、测试、说明及解包后的自有构建代码做脱敏复核。PowerShell 可设 `$prefix = 'sk-' + 'ant-'`，再执行 `git grep --untracked -IlF -e $prefix -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.css' '*.cs' '*.md'`。只列文件名，返回 1 才是无命中，命中或扫描错误都要处理。该命令只覆盖指定源码后缀，另查解包后的构建文本。复核分发包无凭据、真实历史、私密 URL、调试映射或日志。不要读取本机凭据。
- [ ] `pnpm typecheck` 对应 `tsc -b --pretty false`，`pnpm test` 对应 `vitest run`。派工基线 94 个文件、1,848 项中 1,847 通过，不作为本次实跑结论。`packages/desktop/electron/helper.spec.ts` L485–496 在助手缺失时会跳过，FG 用例要求前台句柄大于 0。确认本次生成助手、有真实前台窗口后复跑该文件和全套，零失败且关键集成无跳过才放行。
- [ ] `scripts/build-helper.mjs` L79–136 缺编译器、编译失败或结构体尺寸不符可只警告。检查本次产物、五项布局自检和最终包内 **clipchan-helper.exe**。`scripts/smoke-main.mjs` L50–59、L82–110 验证临时目录、托盘、IPC 和尺寸。`packages/desktop/electron/main.ts` L1905–1906 的 smoke 会跳过真实助手与剪贴板，要另做真实投递。
- [ ] `scripts/package-win.mjs` L53–104、L130–183 先清子进程 `ELECTRON_RUN_AS_NODE`，编译助手，缺失时可能用减配配置继续。`scripts/build-main.mjs` L39–80 将主进程及 preload 打成 CJS，随后桌面 Vite 构建主窗与截图页，见 `packages/desktop/vite.config.ts` L28–45。脚本准备解压版 Electron 副本，再调用 electron-builder 生成 portable 和 NSIS，参数 `--publish never`。正式包不用 `--skip-helper`、`--dir` 或 `--portable-only`。
- [ ] `packages/desktop/electron-builder.yml` L24–36、L133–169 定义根目录下名为 **release** 的输出目录、图标、助手及 GitHub 目标。预期产物名为 **Clipchan.exe**（便携版）、**Clipchan-Setup-1.3.0.exe**（安装版）、**latest.yml**（更新清单）及 **Clipchan-Setup-1.3.0.exe.blockmap**（差分元数据，以实产为准）。`scripts/package-win.mjs` L185–212 仅列目录并检查便携版或解包主程序，旧产物也可能混入。逐一确认本次生成时间、架构、版本、大小和签名，核对清单安装包名、大小及 SHA-512。独立记录两份可执行文件的 SHA-256。签名后再校验，上传后再回读，安装包和清单不得错配。

### 5.3 实机、发布说明与撤回

1. 在 Windows 10/11 用合成库覆盖新装、v1.2.0 升级、便携版重开、普通权限、断网、真实中文输入法选词及取消、跨屏缩放、助手、外部目标与签名提示。按 `docs/roadmap/README.md` L258–276、L280–295 留证，恢复演练用隔离目录，数据库快照与图片原件分别核对。关键路径未测要标记，不能计入通过。
2. `packages/desktop/electron/updater.ts` L113–122、L132–159 显示手动检查后可自动下载、退出安装或立即重启。实测安装版检查、下载中断恢复、退出安装和版本变化，便携版单独核验，开发环境不代表打包环境。签名状态按实测披露。
3. 参照 `docs/release-notes-1.1.0.md` L1–14 的双版本下载说明。建议摘要为“默认关闭新复制链接的联网预览，升级后可在设置的记录与隐私中开启。搜索可直接筛文件，卡片增加来源和近期时间，单选按空格核对全文或原图。设置支持分组检索。包含此前未发布的土豆姐思维及输入、粘贴和清理保护。”若 §3.6 通过，再补原文框 Ctrl+Enter 和发送范围。附安装方式、签名、校验值和已知限制。
4. 发布人确认目标仓库 **jfxb666/clipchan**、授权和已验证的版本标签对应同一候选提交。由 DeepSeek 用 `gh` 核对现有版本，基于已存在标签建草稿，使用 `--verify-tag`、`--draft`，逐项附本次确认的资产和摘要，禁止整目录上传。先按路线图 L286 小范围试用，再经维护者确认公开，下载回验及回装，最后同步首页。若已公开后发生错贴、隐私或清单问题，停止分发问题版本，保留备份，修复后用更高版本重新验证，不覆盖已发布资产。
