/**
 * 跨平台共享的类型契约。这里的所有类型都必须能同时在 Electron 主进程、
 * 渲染进程与移动端里使用，因此**不得** import 任何 electron / node 模块。
 */

import type { SearchNode, SearchTimeRange } from './logic/searchQuery';

/**
 * 一条剪贴板记录的内容类别。
 *
 * ★ v0.6.0 加 'files'：从资源管理器复制的文件列表（CF_HDROP）。
 *   它和 'image' 一样是"有实体"的类别 —— 内容不是一段可直接展示的文本，
 *   而是磁盘上若干文件的路径列表，所以 classify() 永远不产出它（由 watcher 判定）。
 */
export type Kind = 'text' | 'link' | 'code' | 'path' | 'number' | 'image' | 'files';

/** 侧栏与筛选条能表达的查询类别（比 Kind 多出聚合与收藏）。 */
export type KindFilter = Kind | 'all' | 'favorite' | 'text-group';

/** 列表查询参数。排序与分页一律在 SQL 里完成，渲染进程不再二次过滤。 */
export interface ListQuery {
  kind?: KindFilter;
  /** 搜索词。文本匹配 content，图片匹配现场拼出的尺寸/体积描述。 */
  q?: string;
  /**
   * v1.0.0 ⑧：结构化搜索表达式（由 core 的 parseSearch 产出）。
   * ★ 给了 expr 就走 matchSearch 的应用层求值，**不再用 q 的 LIKE 三路**；
   *   q 与 expr 同时给时以 expr 为准（解析器已经把自由文本收进 text 叶子）。
   */
  expr?: SearchNode;
  /** v1.0.0 ⑧：时间范围（毫秒时间戳，含端点）。任一端缺省表示该端不限。 */
  time?: SearchTimeRange;
  /** v1.0.0 ⑥：标签过滤，AND 语义（必须同时带这些标签）。空数组等同不限。 */
  tags?: string[];
  /** v1.0.0 ⑥：文件夹过滤。字符串=该文件夹下的记录；null=只看未归类；undefined=不限。 */
  folderId?: string | null;
  /**
   * v1.2 C1 一键整理：只看**没有标签**的活跃记录（筛选语义，不是标签匹配）。
   * ★ 省略 = 不限；给 true 才生效。list 与 count 共用同一条件（SQL 走 tags IS NULL）。
   */
  untagged?: boolean;
  limit?: number;
  offset?: number;
}

/** 回收站查询参数（只有分页；回收站不参与类别/关键词筛选）。 */
export interface TrashQuery {
  limit?: number;
  offset?: number;
}

/**
 * 恢复一条的结果。
 *
 * ★ 用结果对象而不是异常表达"没恢复成"：同内容已在活跃列表时唯一索引会挡住 UPDATE，
 *   这不是错误而是**正常的用户可解释状态**，界面要能提示「同内容已在列表中」。
 */
export interface RestoreResult {
  ok: boolean;
  /** 失败原因：duplicate = 同内容已在活跃列表；missing = id 不在回收站里。 */
  reason?: 'duplicate' | 'missing';
}

/** 硬删（purge / emptyTrash）的结果：removed 是实际删掉的条数。 */
export interface PurgeResult {
  removed: number;
}

/** 给界面看的记录投影：原图磁盘路径与哈希不出主进程。 */
export interface ClipItemDTO {
  id: string;
  kind: Kind;
  preview: string;
  thumbUrl?: string;
  createdAt: number;
  pinned: boolean;
  truncated?: boolean;
  sizeLabel?: string;
  source: 'capture' | 'merge';
  /** 来源可执行文件名，如 "Code.exe"；未知时为 undefined（绝不写 "__unknown__" 这种兜底串）。 */
  sourceApp?: string;
  /** 在回收站里的时间戳；活跃记录为 undefined。 */
  deletedAt?: number;
  /** 图片原始宽高（v0.4.0 瀑布流算列高用）；非图片或无记录时 undefined。 */
  width?: number;
  height?: number;
  /** 文件记录里的文件个数（v0.6.0）；非文件记录为 undefined。绝对路径不出主进程。 */
  fileCount?: number;
  /** 这条记录带富文本（text/html）原样（v0.6.0）：粘贴时能保留加粗/列表/表格。 */
  hasRich?: boolean;
  /** v1.0.0 ⑥：标签列表；没有标签时 undefined（不返回空数组，省 IPC 载荷）。 */
  tags?: string[];
  /** v1.0.0 ⑥：所在文件夹 id；未归类为 undefined。 */
  folderId?: string;
  /** 仅 kind==='link' 且缓存命中时存在 */
  urlPreview?: UrlPreviewDTO;
}

/**
 * 一个整理文件夹（v1.0.0 ⑥）。支持多级（最多 3 层，见 organize.ts 的 MAX_FOLDER_DEPTH）。
 * ★ 只暴露界面需要的字段；树结构由渲染层用 core 的 buildFolderTree 现场拼，主进程只给平表。
 */
export interface FolderDTO {
  id: string;
  name: string;
  /** 父文件夹 id；顶层为 null。 */
  parentId: string | null;
  /** 该文件夹下的活跃记录条数（不含子文件夹、不含回收站）。 */
  itemCount: number;
}

/** 新建文件夹的入参。 */
export interface FolderInput {
  name: string;
  parentId?: string | null;
}

/**
 * 一个标签 + 它被多少条**活跃**记录用过（v1.0.0 ⑥ 标签筛选面板用）。
 *
 * ★ 由主进程现算而不是落一张 tags 表：标签只是 items.tags 这个 JSON 列的内容，
 *   多一张表就多一处要跟软删/去重/导入导出保持同步的副本。数量级是"标签种类"
 *   而不是"记录条数"，全表扫一遍即可，不值得为它改 schema。
 */
export interface TagCountDTO {
  tag: string;
  count: number;
}

/** 链接预览缓存：主进程抓取后落库，列表渲染时挂到 ClipItemDTO 上。 */
export interface UrlPreviewDTO {
  /** 归一化后的 URL，与 items.content 一致 */
  url: string;
  /** 网页标题；抓不到时为空串 */
  title: string;
  /** 主机名（已去 www.） */
  domain: string;
  /** 站点图标地址；抓不到时为空串 */
  iconUrl: string;
  /** 抓取时间戳（毫秒） */
  fetchedAt: number;
}

/**
 * 一条片段（v0.6.0 片段库）。
 *
 * ★ 与 items 的区别：items 是"复制过什么"，snippets 是"用户刻意存下来要反复用的"。
 *   所以它有自己的表、自己的排序（最近使用优先），不参与历史上限淘汰。
 */
export interface Snippet {
  id: string;
  /** 列表上显示的名字；空串表示用内容首行兜底（由 UI 的 snippetLabel 决定）。 */
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  /** 被粘贴/复制的次数：排序时"常用的"靠前。 */
  useCount: number;
}

/** 新增或修改一条片段的入参（id 缺省 = 新增）。 */
export interface SnippetInput {
  id?: string;
  title: string;
  content: string;
}

/** 自动更新的进度快照（主进程 → 设置页）。 */
export interface UpdateStatus {
  state: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'downloaded' | 'error';
  /** 可用/已下载的版本号；其余状态为 undefined。 */
  version?: string;
  /** 下载百分比 0-100；只有 downloading 时有意义。 */
  percent?: number;
  /** 出错时的中文原因（不弹英文原始报文）。 */
  message?: string;
}

export type ThemeMode = 'auto' | 'light' | 'dark';
export type UiDensity = 'compact' | 'comfortable';
export type ThemePreset = 'slate' | 'paper';

/** 列表布局模式（v0.4.0）：只是 list 视图内部的排列方式，不是新的 View。 */
export type ListLayout = 'list' | 'timeline' | 'masonry' | 'source';

export interface Settings {
  theme: ThemeMode;
  /** 配色预设与明暗模式独立。 */
  themePreset: ThemePreset;
  uiDensity: UiDensity;
  inspectorOpen: boolean;
  /** 只控制联网抓取，本地 URL 解析始终可用。 */
  urlPreviewEnabled: boolean;
  historyLimit: number;
  imageBudgetMB: number;
  widgetSize: number;
  widgetCorner: 'remember' | 'bottom-right';
  hideOnBlur: boolean;
  autoPaste: boolean;
  hotkeyActivate: string;
  hotkeyWidget: string;
  /** 截图标注热键（v0.5.0）。 */
  hotkeyCapture: string;
  /** 回收站上限（条）。超出后硬删最旧的回收站记录并删盘。 */
  trashLimit: number;
  /** 列表布局模式（v0.4.0）。只影响排列，不影响筛选。 */
  listLayout: ListLayout;
  /**
   * 不记录来源应用白名单的反面（v0.6.0）：exe 文件名列表，小写比较。
   * 命中就整条丢弃 —— 密码管理器 / 银行网页这类不该留痕的来源靠它挡住。
   */
  excludeApps: string[];
  /**
   * 拼接选中项时的连接符（v1.2 A3）。默认 CRLF 与旧版一致；
   * 设置页可换成逗号/空格或 ≤8 字符的自定义值，落库前过 sanitizeSettings 白名单。
   */
  mergeSeparator: string;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'auto',
  themePreset: 'slate',
  uiDensity: 'compact',
  inspectorOpen: true,
  urlPreviewEnabled: false,
  historyLimit: 200,
  imageBudgetMB: 512,
  widgetSize: 280,
  widgetCorner: 'bottom-right',
  hideOnBlur: true,
  autoPaste: true,
  hotkeyActivate: 'Control+' + '\u0060',
  hotkeyWidget: 'Alt+C',
  hotkeyCapture: 'Control+Alt+S',
  trashLimit: 200,
  listLayout: 'list',
  excludeApps: [],
  mergeSeparator: '\r\n',
};

export interface HotkeyStatus {
  activate: boolean;
  widget: boolean;
  /** v0.5.0 截图热键是否注册成功。 */
  capture: boolean;
  /** 快捷键被系统或其他程序占用时，界面上要如实说明。 */
  conflicts: string[];
}

/** 截图一次的目标显示器（主进程 → overlay 渲染层）。 */
export interface CaptureTarget {
  /** screen.Display.id */
  displayId: number;
  /** 该显示器在 DIP 空间的矩形（overlay 窗口就摆在这）。 */
  bounds: { x: number; y: number; width: number; height: number };
  /** DPI 缩放：底图物理像素 = CSS 像素 × scaleFactor。 */
  scaleFactor: number;
  /** 底图（PNG data URL，物理像素尺寸）。 */
  dataUrl: string;
}

export type CaptureAction = 'copy' | 'paste' | 'save';

export interface CaptureFinishPayload {
  displayId: number;
  /** 裁剪后的 PNG data URL。 */
  pngDataUrl: string;
  action: CaptureAction;
}

export interface CaptureResult {
  ok: boolean;
  /** 落库后的记录 id（成功时必有）。 */
  id?: string;
  /** 用户存文件时点了取消 / 按 Esc 取消截图。 */
  cancelled?: boolean;
  /** ok:false 且非取消时的中文原因。 */
  reason?: string;
}

export type OcrLang = 'eng' | 'chi_sim';

export interface OcrStatus {
  ready: boolean;
  languages: OcrLang[];
  missing: OcrLang[];
  /** 上次失败的中文原因；没失败过为 undefined。 */
  error?: string;
}

export interface OcrProgress {
  phase: 'download' | 'recognize';
  /** 0–1；未知总量时为 -1。 */
  ratio: number;
  message: string;
}

export interface OcrResult {
  text: string;
  /** tesseract 给的 0–100 置信度。 */
  confidence: number;
  ms: number;
}

/** 一次提示词优化的历史记录（v0.5.0）。 */
export interface OptimizeHistoryEntry {
  id: string;
  /** 送进去的原文。 */
  source: string;
  /** 拿回来的结果全文。 */
  output: string;
  sceneId: string;
  mode: 'user' | 'system';
  providerId: string;
  /** provider 名字的快照：provider 后来被删也能看懂这条是谁生成的。 */
  providerName: string;
  createdAt: number;
}

export interface GhostState {
  active: boolean;
  /** 剩余毫秒数；未激活时为 0。 */
  remainingMs: number;
  /** 计划结束时间戳（毫秒）；未激活时为 null。 */
  until: number | null;
}

export interface PasteResult {
  ok: boolean;
  /**
   * 失败原因。
   * - `no-target`：没有可粘贴的目标窗口（或窗口已失效）
   * - `elevated`：目标窗口以管理员权限运行，助手无法投递
   * - `send-failed`：投递失败
   * - `missing`：记录还在但内容没了（文件路径列表为空、原文件被删）
   */
  reason?: 'no-target' | 'elevated' | 'send-failed' | 'missing';
}

/** 屏幕置顶使用记录 id 或临时纯文本，不改变记录的收藏状态。 */
export interface PinPayload {
  itemId?: string;
  text?: string;
  title?: string;
}

export interface PinResult {
  ok: boolean;
  pinId?: string;
  count?: number;
  reason?: string;
}

export interface Capabilities {
  autoPaste: boolean;
  globalHotkey: boolean;
  backgroundCapture: boolean;
  frostedGlass: boolean;
}

export interface WordCloudData {
  words: { word: string; weight: number }[];
  totalItems: number;
}

/** 界面导航目标：主进程托盘菜单 / 全局热键 -> 渲染进程（Task 9 接线）。 */
export type NavigateTarget = 'list' | 'settings' | 'wordcloud' | 'optimize';

/** 连续复制提示（spec §7.5）：只提示 + 预选，**绝不自动合并**。 */
export interface BurstHint {
  ids: string[];
  count: number;
}

/** AI 协议（与 @clipchan/ai 的 AiProtocol 镜像：core 不依赖 ai 包，避免构建依赖）。 */
export type AiProtocol = 'openai-compat' | 'anthropic' | 'gemini';

/** 结构化后的 AI 错误：主进程把 HTTP/网络异常统一成这个形状再上抛。 */
export interface AiError {
  kind: 'auth' | 'network' | 'timeout' | 'rate-limit' | 'bad-response' | 'unknown';
  status?: number;
  message: string;
}

/**
 * 给界面看的 provider 投影。
 * ★ 只有掩码（Review Focus 6）：apiKey 绝不出现在这个对象里。
 */
export interface AiProvider {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyMask: string;
}

/** 保存 provider 的入参：apiKey 只上行，不回读。 */
export interface AiProviderInput {
  id?: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

/** 一次提示词优化请求（sceneId 由渲染层选，主进程查场景与 Key）。 */
export interface OptimizeRequest {
  providerId: string;
  text: string;
  sceneId: string;
  mode: 'user' | 'system';
  extra?: string;
  /** 渲染层生成的请求标识：流式增量按它配对，过期请求的增量直接丢弃。 */
  requestId: string;
}

/** 流式增量：同一次优化请求的中间结果（只含已可展示的成品文本）。 */
export interface OptimizeDelta {
  requestId: string;
  text: string;
}

export interface OptimizeResult {
  optimized: string;
  notes: string[];
  degraded: boolean;
}

/** 一次剪贴板 AI 助手的请求（v1.0.0 第 ⑤ 项）。 */
export interface AssistRequest {
  /** 用哪个 AI provider；id 必须已配置且有 Key。 */
  providerId: string;
  /** 动作 id；内置六动作之外还有 'custom'（v1.2 D1，用户固化的提示词）。非法值由主进程拒绝。 */
  action: 'translate' | 'summarize' | 'rewrite' | 'explain' | 'extract' | 'tags' | 'custom';
  /** 原文。空串由主进程拒绝（没有素材可处理）。 */
  text: string;
  /** 只有 action === 'translate' 时有意义：目标语言 id（如 'en'）。其余动作忽略。 */
  targetLang?: string;
  /** 用户的额外要求，可为空。 */
  extra?: string;
  /** 只有 action === 'custom' 时有意义：自定义动作的展示名与提示词。缺提示词由主进程拒绝。 */
  custom?: { name: string; prompt: string };
}

/** 一次剪贴板 AI 助手的结果（v1.0.0 第 ⑤ 项）。 */
export interface AssistResult {
  /** 结果正文。 */
  text: string;
  /** true = 模型没按 <result> 契约输出，正文是整段回复的兜底（界面要提示）。 */
  degraded: boolean;
}

/**
 * 用户固化的自定义 AI 动作（v1.2 D1）。
 *
 * ★ 持久化走 KV（键 'aiCustomActions'，与 aiProviders 同款 getSettingValue/setSettingValue），
 *   **不能加进 Settings 类型**——sanitizeSettings 只认 Settings 里声明过的键，
 *   进了那里反而会在落库时被剥掉。
 */
export interface CustomAction {
  id: string;
  /** 按钮文案；trim 后非空且 ≤12 字。 */
  name: string;
  /** 发给模型的提示词（system）；trim 后非空且 ≤2000 字符。 */
  prompt: string;
}

/** 保存自定义动作的入参：id 缺省 = 新增（主进程分配 id）；带了就覆盖那条（upsert）。 */
export interface CustomActionInput {
  id?: string;
  name: string;
  prompt: string;
}

/**
 * v1.2 E1 通用格式导出（文本包）的目标格式。
 * md = 可读的 Markdown 文档；json = 全字段的机器可读清单；csv = 表格（Excel 可直接打开）。
 */
export type TextExportFormat = 'md' | 'json' | 'csv';

/**
 * 导出为 zip 备份包的结果。
 *
 * ★ 为什么用「ok + cancelled」而不是抛异常表达取消：用户点「取消」是**正常操作**，
 *   不是失败 —— 界面不该弹「导出失败」，也不该把取消当成成功去提示路径。
 */
export interface ExportResult {
  ok: boolean;
  /** 用户在保存对话框里点了取消：既不是成功也不是失败，界面静默返回。 */
  cancelled?: boolean;
  /** 落盘路径（ok:true 时必有）。 */
  path?: string;
  /** 包内记录条数。 */
  items?: number;
  /** 原图文件已丢失、只导出了记录的条数（这些条目导入回来没有图）。 */
  missingImages?: number;
  /** ok:false 且非取消时的原因；如实上报，不假装成功。 */
  reason?: string;
}

/**
 * 从 zip 备份包导入的结果。
 *
 * ★ 四类计数分开报：用户要知道「进来了多少」以及「为什么剩下的没进来」
 *   （重复 / 坏条 / 缺图是三种完全不同的解释）。
 */
export interface ImportResult {
  ok: boolean;
  /** 用户在打开对话框里点了取消。 */
  cancelled?: boolean;
  /** 实际写入的条数。 */
  imported?: number;
  /** 因 id 或内容哈希已存在而跳过的条数（绝不覆盖现有数据）。 */
  skippedDuplicate?: number;
  /** 因条目本身不合法（缺字段 / 包内图片缺失）而跳过的条数。 */
  skippedInvalid?: number;
  /** 其中因包内图片文件缺失而跳过的条数（是 skippedInvalid 的子集）。 */
  missingImages?: number;
  /** ok:false 且非取消时的原因（例如「这不是 Clipchan 的备份包」）。 */
  reason?: string;
}

/**
 * 主进程推给界面的浮层提示（app:toast 的负载）。
 * kind 只有三档，与 ToastTone 的 ok/warn/error 不是一一对应：info 是"说一声"而不是"成功"，
 * 映射集中在 toastText.appToastTone 里，避免两边各写一套。
 */
export interface AppToast {
  message: string;
  kind: 'info' | 'warn' | 'error';
}

/** preload 暴露给渲染进程的完整 API。任何新增能力都必须先加到这里。 */
export interface ClipchanApi {
  items: {
    list(q: ListQuery): Promise<ClipItemDTO[]>;
    paste(id: string): Promise<PasteResult>;
    remove(id: string): Promise<void>;
    togglePin(id: string): Promise<void>;
    clearUnpinned(): Promise<void>;
    clearAll(): Promise<void>;
    /** sep 为拼接分隔符（v1.2 A3），省略时主进程按 CRLF 处理；载荷在主进程先过闸再进库。 */
    mergeSelected(ids: string[], sep?: string): Promise<{ ok: boolean; id?: string; reason?: string }>;
    /** 只复制到剪贴板，不贴回原窗口、不消耗目标窗口（右键「复制到剪贴板」）。 */
    copy(id: string): Promise<PasteResult>;
    /**
     * 原图的可展示 URL（桌面端是 clipchan-img://image/... 协议 URL，手机端是 data URL）。
     * 没有原图（文本行 / id 不存在 / 文件已丢）→ ''，不抛。
     */
    getFullImage(id: string): Promise<string>;
    /** 与 list 同条件的总条数（分页时界面要显示"共 N 条"而不是"已加载 N 条"）。 */
    count(q: ListQuery): Promise<number>;
    /**
     * 带表达式的搜索一次返回"这一页 + 总数"（T-M1）：list 与 count 是同一轮操作里的
     * 两次调用，分开发就会让主进程把候选各扫一遍。渲染层拿不到这条时（老 preload /
     * 非 Electron 平台）回退 list + count 两条。
     */
    searchPage(q: ListQuery): Promise<{ items: ClipItemDTO[]; total: number }>;
    /**
     * 导出全部活跃记录为 zip 备份包（含原图），落盘路径由用户在保存对话框里选。
     * 用户取消 → { ok:false, cancelled:true }；失败回 ok:false + reason（不假装成功）。
     */
    exportAll(): Promise<ExportResult>;
    /**
     * 从 zip 备份包导入（用户在打开对话框里选包）。
     * 绝不覆盖现有数据：重复 id / 重复哈希一律跳过并计数；用户取消 → cancelled:true。
     */
    importAll(): Promise<ImportResult>;
    /**
     * v1.2 E1：导出全部活跃记录为通用文本格式（Markdown / JSON / CSV）。
     * 与 exportAll 同一套取消/失败语义（取消 → cancelled:true）；图片条目只落占位说明
     * （文本包不带图片本体，要图请用 exportAll 的 zip 备份包）。
     */
    exportText(format: TextExportFormat): Promise<ExportResult>;
    /** 正文全文（列表预览是截断的）；图片行或 id 不存在 → ''。 */
    getText(id: string): Promise<string>;
    /** 把一段纯文本存成一条普通记录（kind='text'）。空串回 ok:false。 */
    saveText(text: string): Promise<{ ok: boolean; id?: string }>;
    /**
     * 一键粘贴为纯文本（v0.6.0，Ctrl+Shift+V）：丢弃 text/html 只写纯文本。
     * 从网页复制的内容贴到记事本里会带上格式，这个入口给"我只要字"的场景。
     */
    pastePlain(id: string): Promise<PasteResult>;
    /** 批量粘贴：把多条记录按列表顺序用换行拼成一段再贴出去。 */
    pasteMany(ids: string[]): Promise<PasteResult>;
    /**
     * v1.2：把**任意**文本（不必是库里的记录）写进剪贴板并尝试贴回原窗口。
     * 与 pasteItem 同一编排但不查库、不 touch（历史顺序不变）；编辑再粘贴、
     * OCR 直贴、片段使用都复用这条通道。结果语义与 PasteResult 一致：
     * `no-target` = 已复制、只是没有可贴的目标窗口。
     */
    pasteText(text: string): Promise<PasteResult>;
    /** 批量删除（软删进回收站）；返回实际删掉的条数。 */
    removeMany(ids: string[]): Promise<number>;
    /** 批量收藏 / 取消收藏。 */
    pinMany(ids: string[], pinned: boolean): Promise<void>;
    /** 把一条记录拖到外部应用（Electron webContents.startDrag；只有主进程能做）。 */
    startDrag(id: string): Promise<void>;
    /** v1.0.0 ⑥：整体替换一条记录的标签（传入已 sanitize 的标签串）。 */
    setTags(id: string, tags: string[]): Promise<void>;
    /**
     * v1.2 C1 一键整理：批量整体替换标签（与 setTags 同语义：整体替换，空数组=清空）。
     * 返回实际改动条数；id 不存在的条目跳过、不抛（拉取与应用之间记录可能被删）。
     */
    applyTagsBulk(entries: { id: string; tags: string[] }[]): Promise<number>;
    /** v1.0.0 ⑥：把一条记录放进文件夹；folderId=null 表示移出到未归类。 */
    setFolder(id: string, folderId: string | null): Promise<void>;
    /** v1.0.0 ⑥：全部活跃记录的标签及其条数（count 降序、tag 升序），供筛选面板枚举。 */
    listTags(): Promise<TagCountDTO[]>;
    /** 回收站列表（按删除时间倒序）；缩略图同样走协议 URL。 */
    trashList(q: TrashQuery): Promise<ClipItemDTO[]>;
    /** 回收站总条数（分页显示"共 N 条"）。 */
    trashCount(): Promise<number>;
    /**
     * 从回收站恢复。**同内容已在活跃列表时返回 ok:false / reason:'duplicate'，不抛异常**——
     * 恢复是用户点的"撤销"，不该因为内容重复就报错崩界面；界面据此提示
     * 「同内容已在列表中」。
     */
    restore(id: string): Promise<RestoreResult>;
    /** 永久删除（删盘）。回收站里的行与活跃行都适用。 */
    purge(ids: string[]): Promise<PurgeResult>;
    /** 清空回收站（全部硬删 + 删盘）。 */
    emptyTrash(): Promise<PurgeResult>;
    onChanged(cb: () => void): () => void;
    /** 连续复制 3 条：把这几条预选并浮出提示条（不合并）。 */
    onBurstHint(cb: (hint: BurstHint) => void): () => void;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: Partial<Settings>): Promise<Settings>;
    onChanged(cb: (s: Settings) => void): () => void;
  };
  ghost: {
    get(): Promise<GhostState>;
    set(minutes: number): Promise<GhostState>;
    onChanged(cb: (g: GhostState) => void): () => void;
  };
  app: {
    setMode(mode: 'main' | 'widget'): Promise<void>;
    hide(): Promise<void>;
    setWidgetSize(px: number): Promise<void>;
    /** 小组件按内容设置高度（用户反馈「小组件有一大部分是空白」）。 */
    setWidgetHeight(px: number): Promise<void>;
    /**
     * 自绘缩放手柄：按增量改窗口尺寸。
     * `shape=false` 表示拖拽进行中（先不重设窗口圆角，逐帧 setShape 会掉帧），
     * 松手时用 `shape=true`（或不传）补一次圆角。
     */
    resizeBy(dw: number, dh: number, shape?: boolean): Promise<void>;
    getHotkeyStatus(): Promise<HotkeyStatus>;
    getAutoStart(): Promise<boolean>;
    setAutoStart(on: boolean): Promise<boolean>;
    openDataFolder(): Promise<void>;
    onMode(cb: (mode: 'main' | 'widget') => void): () => void;
    /** 每次显示时触发，即使面板模式没变。 */
    onShown(cb: (info: { mode: 'main' | 'widget' }) => void): () => void;
    /** 托盘「设置…」/ 热键唤出：要求界面切到某个视图。 */
    onNavigate(cb: (target: NavigateTarget) => void): () => void;
    /**
     * 主进程主动推的浮层提示。
     * ★ 主进程才是很多提示的唯一知情方（恢复遇到重复、删盘失败、导入汇总），
     *   不暴露这条订阅，那些 toast 就永远到不了界面，用户看到的是"点了没反应"。
     */
    onToast(cb: (t: AppToast) => void): () => void;
    /** 手动检查更新（设置页「检查更新」）。开发态 / 便携版返回 state:'idle'。 */
    checkUpdate(): Promise<UpdateStatus>;
    /** 已下载完成时立即重启安装；否则什么都不做。 */
    applyUpdate(): Promise<void>;
    /** 更新进度推送（检查中 / 下载百分比 / 已就绪 / 出错）。 */
    onUpdate(cb: (s: UpdateStatus) => void): () => void;
  };
  wordcloud: {
    today(): Promise<WordCloudData>;
    exportPng(): Promise<{ ok: boolean; path?: string }>;
  };
  clipboard: {
    /** 只写系统剪贴板：不查库、不 touch、不模拟粘贴（优化面板「复制」用）。 */
    writeText(text: string): Promise<void>;
  };
  /** 片段库（v0.6.0）：用户刻意存下来反复用的内容，独立于剪贴板历史。 */
  snippets: {
    list(): Promise<Snippet[]>;
    /** id 缺省 = 新增；带了就覆盖那条。返回全量列表（界面直接替换）。 */
    save(input: SnippetInput): Promise<Snippet[]>;
    remove(id: string): Promise<Snippet[]>;
    /** 把片段写进剪贴板并累计使用次数（不贴回窗口，避免误伤当前焦点）。 */
    use(id: string): Promise<Snippet[]>;
    /** 展开片段变量后直接粘贴回原窗口。 */
    paste(id: string): Promise<PasteResult>;
    onChanged(cb: () => void): () => void;
  };
  pin: {
    open(payload: PinPayload): Promise<PinResult>;
    closeAll(): Promise<{ closed: number }>;
    count(): Promise<number>;
  };
  /**
   * v1.0.0 ⑥：整理文件夹。
   * ★ 写操作一律返回**变更后的完整平表**（与 snippets 同一范式），界面据此重建树，不必二次拉取。
   */
  folders: {
    list(): Promise<FolderDTO[]>;
    create(input: FolderInput): Promise<FolderDTO[]>;
    rename(id: string, name: string): Promise<FolderDTO[]>;
    /** 改父级；parentId=null 表示提升为顶层。非法移动（成环/超深）返回**原表不变**，不抛。 */
    move(id: string, parentId: string | null): Promise<FolderDTO[]>;
    /** 删文件夹：里面的记录回到未归类（不删记录）。 */
    remove(id: string): Promise<FolderDTO[]>;
  };
  ai: {
    /** Key 已掩码：只回 keyMask 与 hasKey。 */
    listProviders(): Promise<AiProvider[]>;
    /** apiKey 仅上行；没传就保留原 Key（编辑时不清空）。 */
    saveProvider(p: AiProviderInput): Promise<AiProvider[]>;
    removeProvider(id: string): Promise<AiProvider[]>;
    listModels(id: string): Promise<string[]>;
    test(id: string): Promise<{ ok: boolean; error?: AiError; model?: string }>;
    optimize(req: OptimizeRequest): Promise<OptimizeResult>;
    /** 中断一次在途的优化请求（按 requestId）；没有在途请求时静默返回。 */
    cancel(requestId: string): Promise<void>;
    /** 剪贴板 AI 助手：翻译/总结/改写/解释/提取要点 + 自定义动作（v1.0.0 第 ⑤ 项 / v1.2 D1）。 */
    assist(req: AssistRequest): Promise<AssistResult>;
    /** 自定义 AI 动作（v1.2 D1）：列表存在 KV 里（键 'aiCustomActions'），与 snippets 同范式。 */
    listCustomActions(): Promise<CustomAction[]>;
    /** 新增或覆盖一条；返回变更后的整表（上限 12 条，name ≤12 字、prompt ≤2000 字符）。 */
    saveCustomAction(input: CustomActionInput): Promise<CustomAction[]>;
    /** 按 id 删除一条；返回变更后的整表。 */
    removeCustomAction(id: string): Promise<CustomAction[]>;
    /** 只投影 id/name/description（rules 不出主进程）。 */
    scenes(): Promise<{ id: string; name: string; description: string }[]>;
    /** 把优化结果写进剪贴板并贴回目标窗口（不进历史、不刷新排序）。 */
    copyAndPaste(text: string): Promise<PasteResult>;
    /** 优化历史（最新在前）。主进程在 ai.optimize 成功后自动写入，渲染层只读。 */
    history(limit?: number): Promise<OptimizeHistoryEntry[]>;
    historyRemove(id: string): Promise<void>;
    historyClear(): Promise<void>;
    onChanged(cb: () => void): () => void;
    /** 流式增量：requestId 与发起时一致才采用。 */
    onOptimizeDelta(cb: (delta: OptimizeDelta) => void): () => void;
  };
  capture: {
    /** 抓全部屏幕并建 overlay；已有 overlay 时先取消旧的。用户按 Esc 取消 → null。 */
    begin(): Promise<CaptureTarget[] | null>;
    /** overlay 页面启动时按 displayId 取自己那块底图。 */
    target(displayId: number): Promise<CaptureTarget | null>;
    /** 标注完成：落库 + 按 action 分发。 */
    finish(payload: CaptureFinishPayload): Promise<CaptureResult>;
    /** 取消截图（Esc / 右键）：关掉全部 overlay，不留记录。 */
    cancel(): Promise<void>;
  };
  ocr: {
    status(): Promise<OcrStatus>;
    /** 一键下载缺失语言包；返回下载后的状态。失败回 ok:false 状态 + error。 */
    download(): Promise<OcrStatus>;
    /** 识别一条图片记录（id 是 items.id）。 */
    recognize(id: string): Promise<OcrResult>;
    onProgress(cb: (p: OcrProgress) => void): () => void;
  };
  qr: {
    /** 识别该图片记录里的二维码；未识别到返回空串（不抛异常） */
    recognize(id: string): Promise<string>;
  };
  capabilities: Capabilities;
}

/** 平台适配器就是这套 API；core 只认接口，不认宿主。 */
export type PlatformAdapter = ClipchanApi;
