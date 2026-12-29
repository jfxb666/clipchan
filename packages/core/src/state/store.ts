import { create } from 'zustand';
import type {
  AiProvider,
  Capabilities,
  ClipItemDTO,
  FolderDTO,
  FolderInput,
  GhostState,
  HotkeyStatus,
  KindFilter,
  ListQuery,
  PasteResult,
  Settings,
  TagCountDTO,
  TextExportFormat,
  WordCloudData,
} from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { parseSearch, type SearchNode, type SearchTimeRange } from '../logic/searchQuery';
import {
  clearPasteStack, createPasteStack, enqueueItems, peekNextItem, popNextItem, removeQueueItem,
  toggleStackOrder, type PasteStackState,
} from '../logic/pasteStack';
import { getPlatform } from '../platform/adapter';
import {
  GHOST_RESUME_TOAST,
  UNDO_LABEL,
  appToastTone,
  ghostOnToast,
  mergeToast,
  pasteToast,
  removeToast,
  undoToast,
  type ToastAction,
  type ToastTone,
} from '../ui/toastText';
import { TRASH_PAGE_SIZE, nextTrashOffset } from '../ui/trashViewLogic';
import { parseTagSuggestions } from '@clipchan/ai';

/**
 * 界面状态中心（spec §5：core 不认宿主，系统能力一律走 getPlatform()）。
 *
 * 这里刻意不 import 任何 electron / node 模块：同一个 store 既跑在 Electron
 * 渲染进程里，也跑在浏览器预览与 Node 单测里。系统能力由平台适配器提供，
 * 单测用 setPlatform() 注入假实现。
 *
 * 列表分页：items.list({ limit: 200, offset }) 滚到底拉下一页；卡片用 CSS
 * content-visibility 做长列表裁剪，不引虚拟滚动库（spec §8.1）。
 */

/** 每页条数（spec §8.1：limit 200）。 */
export const PAGE_SIZE = 200;
/** 搜索防抖（spec §7.7 实时过滤；连打多次只发一次请求）。 */
export const QUERY_DEBOUNCE_MS = 300;
/** 浮层提示停留时长。 */
export const TOAST_TTL_MS = 3000;
/** Ctrl+Delete 待确认态的存活时间：超时未再按就作废（与设置页 3 秒复位一致）。 */
export const CLEAR_CONFIRM_TTL_MS = 3000;

/**
 * 顶层视图：列表 / 设置 / 今日词云 / 优化面板 / 回收站 / 片段库（spec §6.9 词云是应用内视图）。
 *
 * ★ 回收站也在这里，但**不持久化**：view 只是内存状态，重启回 'list'（既有行为，别顺手改）。
 */
export type View = 'list' | 'settings' | 'wordcloud' | 'optimize' | 'assist' | 'trash' | 'snippets' | 'organize';
/** 窗口形态：主面板 900×620 / 小组件 280×420（spec §6.6）。 */
export type AppMode = 'main' | 'widget';

export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
  /** 可选的按钮式动作；渲染成提示条右侧的小按钮（Toast.tsx 里与文案是兄弟节点）。 */
  action?: ToastAction;
}

/** 连续复制的预选提示（spec §7.5：只预选，不自动合并）。 */
export interface MergeHint {
  count: number;
}

/** 失败后只重试原请求，避免改选或切换粘贴模式后贴错内容。 */
export interface PasteRequest {
  itemId?: string;
  fromStack?: boolean;
  send: () => Promise<PasteResult>;
  onSuccess?: () => void;
  /** 优化视图会自行展示平台返回的提示。 */
  handlesToast?: boolean;
}

export interface ClipStoreState {
  view: View;
  mode: AppMode;
  kind: KindFilter;
  q: string;
  queryPending: boolean;
  pasteStack: PasteStackState;
  pastingId: string | null;
  pasteBanner: { text: string; tone: ToastTone; itemId?: string } | null;
  items: ClipItemDTO[];
  /** 主选中项（列表键盘焦点），等价于 selectedIds[0]。 */
  selectedId: string | null;
  /** 多选：Ctrl / Shift + 单击进候选，用于 Ctrl+M 拼接（spec §6.5）。 */
  selectedIds: string[];
  hoveredId: string | null;
  hasMore: boolean;
  /** 当前分类/搜索词下的真实总数（不是已加载条数）：状态栏「共 N 条」用它。 */
  total: number;
  loading: boolean;
  settings: Settings;
  ghost: GhostState;
  capabilities: Capabilities;
  hotkeys: HotkeyStatus;
  toasts: Toast[];
  mergeHint: MergeHint | null;
  /** Ctrl+Delete 第一次按下后的待确认态（3 秒内再按才真的清空）。 */
  confirmClear: boolean;
  /** 回收站列表（按删除时间倒序，独立分页，与主列表的 kind/搜索无关）。 */
  trashItems: ClipItemDTO[];
  /** 回收站真实总条数（trashCount）；取不到时为 -1。 */
  trashTotal: number;
  trashLoading: boolean;
  /**
   * 最近一次删除的 id，供「撤销」用。
   * ★ 只在删除成功后才写、3 秒后清空：失败回滚时这些行还在列表里，给撤销只会撤出个空。
   */
  lastDeletedIds: string[];
  wordcloud: WordCloudData | null;
  /** 优化面板的原文初值：由卡片「优化」按钮带出（计划 Task 7 Step 3）。 */
  optimizeSource: string;
  /** AI 助手面板的原文初值：由右键菜单「AI 助手…」带出（v1.0.0 第 ⑤ 项）。 */
  assistSource: string;
  /**
   * 最近一次输入被解析器丢掉/降级的片段（非法正则、写错的日期）。
   * ★ 与 q 分开存：q 是用户输入原文（输入框受控），这里是给界面做提示用的派生结果。
   */
  searchErrors: string[];
  /** 标签筛选（AND 语义）；空数组 = 不筛。 */
  tagFilter: string[];
  /**
   * 文件夹筛选，三态：string=该文件夹；null=只看未归类；undefined=不限。
   * ★ 三态必须一路保真传到 ListQuery.folderId —— 省略这个键在 SQL 里等于「不限」。
   */
  folderFilter: string | null | undefined;
  /** 文件夹平表；树由 buildFolderTree 现场构建（主进程只给平表，见 FolderDTO 注释）。 */
  folders: FolderDTO[];
  /**
   * 全库标签统计（标签筛选面板与整理弹窗的候选来源）。
   * ★ 与 folders 一样是**可选能力**：老版本主进程没有 items.listTags，拉不到就当没有，
   *   面板退化成「只能手输标签」，绝不能因此挡住列表。
   */
  knownTags: TagCountDTO[];
  /**
   * 已配置的 AI 模型（给界面判断「有没有能用的模型」）。
   * ★ 与 folders / knownTags 同一考虑：AI 是可选能力，拉不到就当没有，
   *   标签弹窗退化成「只能手输」，绝不能因为没配模型就报错或挡住整理。
   */
  aiProviders: AiProvider[];
  /**
   * 未归类（没有标签）条目数（v1.2 C1 整理页入口按钮「整理未归类（N）」用）。
   * ★ 拉不到（老主进程 / 非 Electron）保持 0：按钮照常显示，只是数字对不上；
   *   它只是个入口提示，不值得为它挡住整理页。
   */
  untaggedCount: number;
  /**
   * 纯 UI 状态（P3 动效层 b 项）：最近一次「粘贴成功」事件的行 id 与递增序号。
   * ★ 不进 db / 不走 IPC，也不参与任何业务判定——列表行据此做一次 400ms 背景脉冲
   *   （tokens.css 的 .cc-flash），把「刚贴的就是这条」指给用户看。
   * ★ 序号是为了同一行连续粘贴两次时动画能重放（同值 set 不会触发重渲染）；
   *   信号只发一次，动画的启停由卡片自己管（本地 state + setTimeout），这里不清零。
   */
  flashId: string | null;
  flashSeq: number;
}

export interface ClipStoreActions {
  setView(view: View): void;
  /** 打开优化面板并带出原文（列表卡片「优化」按钮）。 */
  openOptimize(text: string): void;
  /** 关闭优化面板并清空原文。 */
  closeOptimize(): void;
  /**
   * 打开 AI 助手面板并带出原文（右键菜单「AI 助手…」）。
   * ★ 与 openOptimize 同一范式：带初值 + 关闭时清空 —— 面板里的原文是这一条记录的全文，
   *   留到下次会让人以为新记录也带着上次的内容。
   */
  openAssist(text: string): void;
  /** 关闭 AI 助手面板并清空原文。 */
  closeAssist(): void;
  /**
   * 打开片段库（侧栏入口）。
   * ★ 与 openOptimize 分开：片段库不需要带初值，也没有"关闭时清空"的配套状态。
   */
  openSnippets(): void;
  /**
   * 打开整理视图（侧栏入口）。
   * ★ 与 openSnippets 同一范式：不带初值、没有"关闭时清空"的配套状态。
   */
  openOrganize(): void;
  /** 关闭整理视图回到列表。 */
  closeOrganize(): void;
  setMode(mode: AppMode): void;
  /** 切侧栏分类：清空选中并立刻重新请求（不走防抖）。 */
  setKind(kind: KindFilter): void;
  /** 搜索词：防抖 300ms 后请求，连打多次只发一次。 */
  setQuery(q: string): void;
  flushQuery(): Promise<void>;
  clearFilters(): Promise<void>;
  /** 首屏 / 重新加载（offset 0，替换列表）。 */
  load(): Promise<void>;
  /** 滚到底加载下一页；hasMore=false 时不发请求。 */
  loadMore(): Promise<void>;
  select(id: string | null, opts?: { multi?: boolean }): void;
  moveSelection(delta: number, limit?: number): Promise<void>;
  setHovered(id: string | null): void;
  togglePin(id: string): Promise<void>;
  remove(id: string | string[]): Promise<void>;
  removeSelected(): Promise<void>;
  /** 撤销最近一次删除：逐条 restore + 重新 load；部分失败时如实报数。 */
  undoRemove(): Promise<void>;
  /**
   * 记录刚删掉的 id 并弹出带「撤销」的提示（3 秒窗口）。
   * 内部动作，但导出到 actions 上便于单测直接驱动。
   */
  armUndo(ids: string[]): void;
  pasteSelected(plain?: boolean): Promise<void>;
  pasteItem(id: string, plain?: boolean): Promise<void>;
  runPaste(request: PasteRequest): Promise<PasteResult>;
  dismissPasteBanner(): void;
  retryPaste(): Promise<void>;
  enqueueToStack(ids: string[]): void;
  removeFromStack(id: string): void;
  togglePasteStackOrder(): void;
  pasteNextFromStack(): Promise<void>;
  skipNextFromStack(): void;
  clearStack(): void;
  mergeSelected(): Promise<void>;
  clearUnpinned(): Promise<void>;
  /** 键盘 Ctrl+Delete：第一次只提示，3 秒内再按一次才执行（与设置页的两次点击确认对齐）。 */
  pressClearUnpinned(): void;
  clearAll(): Promise<void>;
  /** 拉回收站第一页（替换列表）。 */
  loadTrash(): Promise<void>;
  /** 打开回收站并拉第一页（侧栏入口 / 托盘导航）。 */
  openTrash(): Promise<void>;
  /** 回收站滚到底加载下一页。 */
  loadMoreTrash(): Promise<void>;
  /** 从回收站恢复一条；失败（duplicate/missing）时**不移除**这一条，如实提示。 */
  restoreFromTrash(id: string): Promise<void>;
  /** 永久删除回收站里的一条（删盘）。 */
  purgeFromTrash(id: string): Promise<void>;
  /** 清空回收站（全部硬删 + 删盘）。破坏性，调用方负责二次确认。 */
  emptyTrash(): Promise<void>;
  /** 导出全部记录为 zip（设置页「数据」区）。用户取消不算失败，静默返回。 */
  exportAll(): Promise<void>;
  /**
   * v1.2 E1：导出全部记录为通用文本格式（Markdown/JSON/CSV，设置页「数据」区）。
   * 结果语义与 exportAll 完全一致（成功报路径、取消静默、失败报原因）。
   */
  exportText(format: TextExportFormat): Promise<void>;
  /**
   * 从 zip 备份包导入（设置页「数据」区）。纯加法：重复 id / 哈希一律跳过，绝不覆盖。
   * 成功后的汇总提示由主进程发（它知道四类计数），这里只刷新列表，不重复 toast。
   */
  importAll(): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  setWidgetSize(px: number): Promise<void>;
  setGhost(minutes: number): Promise<void>;
  /** 本地倒计时；幽灵模式到期或系统时间跳变时用。 */
  tickGhost(): void;
  loadWordCloud(): Promise<void>;
  exportWordCloud(): Promise<void>;
  setAutoStart(on: boolean): Promise<boolean>;
  openDataFolder(): Promise<void>;
  /** 弹一条浮层提示。action 给了就在提示条上渲染成可点按钮（撤销用）。 */
  toast(text: string, tone?: ToastTone, action?: ToastAction): void;
  /**
   * 主进程推来的提示（app:toast）。与本地 toast 共用同一套渲染与自动消失，
   * 单独开一个名字是为了让调用点看得出"这条不是我发的"，将来要改行为（比如去重）也好改。
   */
  pushToast(text: string, tone: ToastTone): void;
  dismissToast(id: number): void;
  setMergeHint(hint: MergeHint | null): void;
  /** 主进程发来连续复制提示：预选这几条 + 浮出提示条（**不合并**，spec §7.5）。 */
  applyBurstHint(ids: string[], count: number): void;
  /** 标签筛选：条件变了旧选中行可能已不在列表里，所以清选中并立刻重载（不走防抖）。 */
  setTagFilter(tags: string[]): void;
  /**
   * 粘贴成功后给对应行发一次闪动信号（P3 动效层 b 项；纯 UI 状态，见 flashId 注释）。
   * ★ 重复粘贴同一行也要有反馈：靠 flashSeq 递增而不是 flashId 变化来触发重渲染。
   */
  flashItem(id: string): void;
  /** 文件夹筛选（三态语义同 ListQuery.folderId）：同上，立刻重载。 */
  setFolderFilter(folderId: string | null | undefined): void;
  /** 拉文件夹平表。文件夹是可选能力：拉不到就静默保持空表，不打扰首屏。 */
  loadFolders(): Promise<void>;
  /** 拉标签统计。同样是可选能力，理由见 loadFolders。 */
  loadKnownTags(): Promise<void>;
  /** 拉已配置的 AI 模型列表。同样是可选能力，理由见 loadFolders。 */
  loadAiProviders(): Promise<void>;
  createFolder(input: FolderInput): Promise<void>;
  renameFolder(id: string, name: string): Promise<void>;
  moveFolder(id: string, parentId: string | null): Promise<void>;
  /** 删文件夹：里面的记录回未归类，所以删完必须重载列表。 */
  removeFolder(id: string): Promise<void>;
  setItemTags(id: string, tags: string[]): Promise<void>;
  setItemFolder(id: string, folderId: string | null): Promise<void>;
  /**
   * v1.2 C1 一键整理：批量整体替换标签。返回实际改动条数（失败回 0，错误 toast 在这里发）。
   *
   * ★ 乐观更新与 setItemTags 同一套：本地先把各条 tags 整体替换（空数组按 DTO 语义
   *   写成 undefined=无标签），失败回滚走 load() 重拉——主进程的 normalizeTags 可能
   *   已把个别标签改写，本地快照拼不出真值。
   * ★ 成功的「已整理 N 条」提示由向导组件发：撤销快照在那里（组件态），toast 上的
   *   「撤销」按钮要带着快照闭包，store 里发就会把撤销拆到两处。
   */
  applyTagsBulk(entries: { id: string; tags: string[] }[]): Promise<number>;
  /** v1.2 C1：拉未归类计数（整理页挂载时刷新一次，应用/撤销一批后再刷）。 */
  loadUntaggedCount(): Promise<void>;
  /**
   * v1.2 C1：给向导拉一批未归类条目（分页参数由调用方给）。
   * ★ 失败原样抛给调用方：向导要区分「真的没有了」与「拉取失败」——
   *   前者是完成态，后者必须停下来提示，绝不能把失败当成整理完毕。
   */
  listUntagged(q: { limit: number; offset: number }): Promise<ClipItemDTO[]>;
  /**
   * 让 AI 给这条记录起标签建议（v1.0.0 ⑥ 可选项）。返回空数组表示没有可用建议。
   *
   * ★ 只返回建议、绝不落库：调用方把结果并进标签草稿，用户点「保存」才写库。
   *   让 AI 直接改数据会绕过用户在弹窗里做的取舍，也无法撤销。
   */
  suggestTagsByAi(itemId: string): Promise<string[]>;
}

export type ClipStore = ClipStoreState & ClipStoreActions;

const INITIAL_CAPABILITIES: Capabilities = {
  autoPaste: false,
  globalHotkey: false,
  backgroundCapture: false,
  frostedGlass: false,
};

const INITIAL_GHOST: GhostState = { active: false, remainingMs: 0, until: null };

const INITIAL_HOTKEYS: HotkeyStatus = { activate: false, widget: false, capture: false, conflicts: [] };

/** 收藏置顶 → 时间倒序（与 SQL 的 ORDER BY pinned DESC, created_at DESC 一致）。 */
function sortItems(items: ClipItemDTO[]): ClipItemDTO[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
}

/** ipcRenderer.invoke 的拒绝被 Electron 用 toString() 拼成 "Error invoking remote method 'channel': Error: 正文"。 */
const IPC_WRAPPER = /^(?:Error invoking remote method '[^']+': )?(?:Error: )?/;

/**
 * 把抛出来的东西变成 toast 文案。
 *
 * ★ IPC 拒绝顶着上面那截样板前缀（数据库的中文报错如「同级已有同名文件夹…」
 *   会被顶到看不见），展示前剥掉 —— 正则与 ui/aiProviderForm.ts 的 IPC_WRAPPER
 *   保持同一份（那边先落地，此处不重复另一个写法）；剥完为空就退回原文，toast 不留白。
 *   非 Error 的值维持 String() 原样。
 */
export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message.replace(IPC_WRAPPER, '') || err.message;
  return String(err);
}

/**
 * 判断这次输入该走老的三路 LIKE 还是走结构化表达式。
 *
 * ★ 为什么要分两条路：纯文本搜索（绝大多数情况）在 SQL 里是一条 LIKE 快路径，
 *   升级成表达式求值会把它变成应用层逐条匹配 —— 普通搜索变慢是不能接受的回归。
 *   所以判据不靠猜字符串，而是看解析结果：解析器把自由文本收进 text 叶子，
 *   于是「单个 text 叶子 + 无 time」本身就等价于纯文本，可以原样折回 q。
 */
function buildSearch(q: string): {
  expr?: SearchNode;
  time?: SearchTimeRange;
  errors: string[];
  keyword?: string;
} {
  const spec = parseSearch(q);
  const errors = spec.errors;
  const expr = spec.expr;
  const plain = expr !== undefined && expr.op === 'leaf' && expr.kind === 'text' && !spec.time;
  if (plain && expr.op === 'leaf') {
    // trim 后为空说明用户只写了空白（或只写了运算符被忽略），当成无关键词。
    const keyword = expr.value.trim();
    return keyword ? { errors, keyword } : { errors };
  }
  const out: { expr?: SearchNode; time?: SearchTimeRange; errors: string[]; keyword?: string } = { errors };
  if (spec.expr) out.expr = spec.expr;
  if (spec.time) out.time = spec.time;
  return out;
}

/**
 * 拼 ListQuery。load() 与 loadMore() 必须走同一个函数：
 * 两处分头拼条件迟早会漂移，出现「第一页 3 条、第二页换了筛选」的怪状。
 *
 * ★ folderFilter 的三态在这里保真：null 要**显式写出 folderId: null**（省略等于"不限"，
 *   语义完全不同）；undefined 则整个键都不出现。
 */
function listQuery(
  s: Pick<ClipStoreState, 'kind' | 'q' | 'tagFilter' | 'folderFilter'>,
  offset: number,
): ListQuery {
  const query: ListQuery = { kind: s.kind, limit: PAGE_SIZE, offset };
  const search = buildSearch(s.q);
  if (search.keyword !== undefined) query.q = search.keyword;
  if (search.expr) query.expr = search.expr;
  if (search.time) query.time = search.time;
  if (s.tagFilter.length > 0) query.tags = [...s.tagFilter];
  if (s.folderFilter !== undefined) query.folderId = s.folderFilter;
  return query;
}

// 防抖定时器与请求序号放在模块作用域：同一个渲染进程只应有一份。
let queryTimer: ReturnType<typeof setTimeout> | null = null;
let confirmTimer: ReturnType<typeof setTimeout> | null = null;
/** 撤销窗口（删除后 3 秒内可反悔）的到期定时器。 */
let undoWindowTimer: ReturnType<typeof setTimeout> | null = null;
let loadSeq = 0;
// 重试闭包不进入可序列化的 store，关闭提示或重置时释放暂存的转换正文。
let retryRequest: PasteRequest | null = null;

function cancelQueryTimer(): void {
  if (queryTimer !== null) clearTimeout(queryTimer);
  queryTimer = null;
}

let toastSeq = 0;
let unsubscribers: (() => void)[] = [];

/** 收起撤销窗口：清定时器 + 丢掉待撤销的 id（幂等）。 */
function clearUndoWindow(): void {
  if (undoWindowTimer) {
    clearTimeout(undoWindowTimer);
    undoWindowTimer = null;
  }
  useClipStore.setState({ lastDeletedIds: [] });
}

/** 定时器在 Node 里 unref，避免单测被挂住的定时器拖住。 */
function unref(timer: ReturnType<typeof setTimeout>): void {
  const t = timer as unknown as { unref?: () => void };
  if (typeof t.unref === 'function') t.unref();
}

/** 仅缓存外观，等宿主返回设置前即可使用上一次的配色。 */
function initialSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS };
  if (typeof document === 'undefined') return settings;
  try {
    const theme = localStorage.getItem('clipchan.theme');
    if (theme === 'dark' || theme === 'light' || theme === 'auto') settings.theme = theme;
    if (localStorage.getItem('clipchan.themePreset') === 'paper') settings.themePreset = 'paper';
    if (localStorage.getItem('clipchan.uiDensity') === 'comfortable') settings.uiDensity = 'comfortable';
  } catch {
    // 存储被禁用时仍使用默认外观。
  }
  return settings;
}

function applyTheme({ theme = 'auto', themePreset = 'slate', uiDensity = 'compact' }: Settings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-preset', themePreset);
  root.setAttribute('data-density', uiDensity);
  try {
    localStorage.setItem('clipchan.theme', theme);
    localStorage.setItem('clipchan.themePreset', themePreset);
    localStorage.setItem('clipchan.uiDensity', uiDensity);
  } catch {
    // 私密浏览或配额不足不能阻止 DOM 同步与设置落库。
  }
}

/** 初始状态（每次取一份新对象，避免共享可变数组）。 */
function initialState(): ClipStoreState {
  return {
    view: 'list',
    mode: 'main',
    kind: 'all',
    q: '',
    queryPending: false,
    pasteStack: createPasteStack(),
    pastingId: null,
    pasteBanner: null,
    items: [],
    selectedId: null,
    selectedIds: [],
    hoveredId: null,
    hasMore: false,
    total: 0,
    loading: false,
    settings: initialSettings(),
    ghost: { ...INITIAL_GHOST },
    capabilities: { ...INITIAL_CAPABILITIES },
    hotkeys: { ...INITIAL_HOTKEYS },
    toasts: [],
    mergeHint: null,
    confirmClear: false,
    trashItems: [],
    trashTotal: -1,
    trashLoading: false,
    lastDeletedIds: [],
    wordcloud: null,
    optimizeSource: '',
    assistSource: '',
    searchErrors: [],
    tagFilter: [],
    folderFilter: undefined,
    folders: [],
    knownTags: [],
    aiProviders: [],
    untaggedCount: 0,
    flashId: null,
    flashSeq: 0,
  };
}

/** 重置到初始状态：单测每个用例之间调用，保证用例互不影响。 */
export function resetClipStore(): void {
  unbindClipStore();
  cancelQueryTimer();
  retryRequest = null;
  if (confirmTimer) {
    clearTimeout(confirmTimer);
    confirmTimer = null;
  }
  if (undoWindowTimer) {
    clearTimeout(undoWindowTimer);
    undoWindowTimer = null;
  }
  ++loadSeq;
  useClipStore.setState(initialState());
}

export const useClipStore = create<ClipStore>((set, get) => ({
  ...initialState(),

  setView: (view) => set({ view }),

  openOptimize: (text) => set({ view: 'optimize', optimizeSource: text }),

  closeOptimize: () => set({ view: 'list', optimizeSource: '' }),

  openAssist: (text) => set({ view: 'assist', assistSource: text }),

  closeAssist: () => set({ view: 'list', assistSource: '' }),

  openSnippets: () => set({ view: 'snippets' }),

  openOrganize: () => set({ view: 'organize' }),

  closeOrganize: () => set({ view: 'list' }),

  setMode: (mode) => set({ mode }),

  setKind: (kind) => {
    if (get().kind === kind) return;
    set({ kind, selectedIds: [], selectedId: null, mergeHint: null });
    void get().load();
  },

  setQuery: (q) => {
    // ★ 语法错误提示必须立刻可见：它跟着输入框走，等 300ms 防抖才更新会让人以为没反应。
    //   请求本身仍然防抖（连打多次只发一次）。
    // 新输入立即废弃旧请求，防止它在新防抖期间提交结果。
    ++loadSeq;
    cancelQueryTimer();
    queryTimer = setTimeout(() => void get().load(), QUERY_DEBOUNCE_MS);
    set({ q, searchErrors: buildSearch(q).errors, queryPending: true });
  },

  flushQuery: async () => {
    // 等最后一次查询提交，而非绑定某个可能已过期、甚至永不返回的请求。
    while (get().queryPending) {
      if (queryTimer !== null) {
        cancelQueryTimer();
        void get().load();
      }
      if (!get().queryPending) return;
      await new Promise<void>((resolve) => {
        const off = useClipStore.subscribe((state) => {
          if (state.queryPending && queryTimer === null) return;
          off();
          resolve();
        });
      });
    }
  },

  clearFilters: () => {
    cancelQueryTimer();
    set({
      kind: 'all', q: '', searchErrors: [], tagFilter: [], folderFilter: undefined,
      selectedIds: [], selectedId: null, mergeHint: null,
    });
    return get().load();
  },

  setTagFilter: (tags) => {
    // 与 setKind 同一套理由：条件变了，旧的选中行可能已经不在列表里了。
    set({ tagFilter: [...tags], selectedIds: [], selectedId: null, mergeHint: null });
    void get().load();
  },

  setFolderFilter: (folderId) => {
    // ★ 三个分支分开写（不写成 folderFilter: folderId 的简写）：null 是「只看未归类」这个
    //   真实条件，不是"没给值"。set 里原样存下，由 listQuery 负责保真到 ListQuery。
    set({ folderFilter: folderId, selectedIds: [], selectedId: null, mergeHint: null });
    void get().load();
  },

  flashItem: (id) => {
    if (!id) return;
    // 只发布事件（id + 序号），动画的启停由 ClipCard 本地管：不清零、不设定时器，
    // store 里少一个计时器就少一处可能漏掉的清理（与 lastDeletedIds 的撤销窗口不同，
    // 这个信号过期无害，谁都不再读它）。
    set({ flashId: id, flashSeq: get().flashSeq + 1 });
  },

  load: async () => {
    cancelQueryTimer();
    const seq = ++loadSeq;
    set({ loading: true, queryPending: true });
    try {
      const platform = getPlatform();
      const query = listQuery(get(), 0);
      // 列表与总数必须同一套条件：分开算会出现「共 3 条」但列表有 5 张卡片。
      // ★ 带表达式的查询一次拿回"页 + 总数"（T-M1）：expr 求值要在应用层逐行做，
      //   list 与 count 分发就是让主进程把候选各扫一遍；searchPage 出自同一个候选集。
      // 普通查询仍走 list + count 两条（SQL 侧本来就便宜，且 count 失败要能单独兜 -1）。
      const [items, counted] = query.expr !== undefined
        ? await platform.items
            .searchPage(query)
            .then((r) => [r.items, r.total] as const)
            .catch(() =>
              // searchPage 拿不到（老 preload / 非 Electron 平台）→ 原样退回旧的两条调用，
              // 不让"少一条新通道"把整页搜索拖垮。
              Promise.all([
                platform.items.list(query),
                platform.items.count(query).catch(() => -1),
              ])
            )
        : await Promise.all([
            platform.items.list(query),
            // 取不到总数就退回已加载条数（宁可少一个准确数字，也不让整页加载失败）。
            platform.items.count(query).catch(() => -1),
          ]);
      if (seq !== loadSeq) return;
      const sorted = sortItems(items);
      const ids = new Set(items.map((it) => it.id));
      const kept = get().selectedIds.filter((id) => ids.has(id));
      if (!kept.length && sorted.length) kept.push(sorted[0]!.id);
      set({
        // 收藏置顶再入列表：与 SQL 的 ORDER BY pinned DESC, created_at DESC 对齐。
        items: sorted,
        queryPending: false,
        total: counted >= 0 ? counted : items.length,
        hasMore: items.length >= PAGE_SIZE,
        selectedIds: kept,
        selectedId: kept[0] ?? null,
        loading: false,
      });
    } catch (err) {
      if (seq !== loadSeq) return;
      set({
        loading: false, queryPending: false, hasMore: false, total: 0,
        items: [], selectedId: null, selectedIds: [], mergeHint: null,
      });
      get().toast(errorText(err), 'error');
    }
  },

  loadMore: async () => {
    const { hasMore, loading, items } = get();
    if (!hasMore || loading || get().queryPending) return;
    const seq = loadSeq;
    set({ loading: true });
    try {
      // ★ 与 load() 用同一个 listQuery(get(), ...)：两处分头拼条件迟早会漂移。
      const next = await getPlatform().items.list(listQuery(get(), items.length));
      if (seq !== loadSeq) return;
      set({
        items: [...get().items, ...next],
        hasMore: next.length >= PAGE_SIZE,
        loading: false,
      });
    } catch (err) {
      if (seq !== loadSeq) return;
      set({ loading: false });
      get().toast(errorText(err), 'error');
    }
  },

  loadTrash: async () => {
    set({ trashLoading: true });
    try {
      const platform = getPlatform();
      // 列表与总数同一轮取：分开算会出现「回收站（3 条）」下面却挂着 5 张卡片。
      const [items, counted] = await Promise.all([
        platform.items.trashList({ limit: TRASH_PAGE_SIZE, offset: 0 }),
        // 取不到总数退回 -1（nextTrashOffset 对 -1 有专门的保守处理）。
        platform.items.trashCount().catch(() => -1),
      ]);
      set({ trashItems: items, trashTotal: counted, trashLoading: false });
    } catch (err) {
      set({ trashLoading: false, trashItems: [], trashTotal: 0 });
      get().toast(errorText(err), 'error');
    }
  },

  select: (id, opts) => {
    if (!id) {
      set({ selectedId: null, selectedIds: [], mergeHint: null });
      return;
    }
    const multi = opts?.multi ?? false;
    if (!multi) {
      set({ selectedId: id, selectedIds: [id], mergeHint: null });
      return;
    }
    const current = get().selectedIds;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    set({ selectedIds: next, selectedId: next[0] ?? null, mergeHint: null });
  },

  moveSelection: async (delta, limit) => {
    while (get().queryPending) await get().flushQuery();
    const { items: all, selectedIds } = get();
    const items = limit === undefined ? all : all.slice(0, limit);
    if (items.length === 0) return;
    const currentId = selectedIds[0] ?? null;
    const index = currentId ? items.findIndex((it) => it.id === currentId) : -1;
    const nextIndex = Math.min(items.length - 1, Math.max(0, index < 0 ? (delta > 0 ? 0 : items.length - 1) : index + delta));
    const target = items[nextIndex];
    if (target) set({ selectedId: target.id, selectedIds: [target.id], mergeHint: null });
  },

  setHovered: (id) => set({ hoveredId: id }),

  loadFolders: async () => {
    try {
      set({ folders: await getPlatform().folders.list() });
    } catch {
      // ★ 文件夹是可选能力（老版本主进程没有这个命名空间）：拉不到就当没有，
      //   绝不能因此弹错或者挡住首屏 —— 列表本身不依赖它。
    }
  },

  loadKnownTags: async () => {
    try {
      set({ knownTags: await getPlatform().items.listTags() });
    } catch {
      // 同上：标签统计是可选能力，拉不到就当没有（整理面板退化成手输标签）。
    }
  },

  loadAiProviders: async () => {
    try {
      set({ aiProviders: await getPlatform().ai.listProviders() });
    } catch {
      // 同上：AI 是可选能力（老版本主进程没有 ai 命名空间），
      // 拉不到就当没配模型，标签弹窗显示「先配模型」的提示即可。
    }
  },

  createFolder: async (input) => {
    try {
      set({ folders: await getPlatform().folders.create(input) });
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  renameFolder: async (id, name) => {
    try {
      set({ folders: await getPlatform().folders.rename(id, name) });
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  moveFolder: async (id, parentId) => {
    try {
      set({ folders: await getPlatform().folders.move(id, parentId) });
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  removeFolder: async (id) => {
    try {
      set({ folders: await getPlatform().folders.remove(id) });
      // ★ 里面的记录回未归类：列表内容真的变了，必须重载。
      //   若当前正停在这个文件夹上，不重置筛选就只剩一张空列表，用户会以为数据丢了。
      if (get().folderFilter === id) set({ folderFilter: undefined });
      void get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  setItemTags: async (id, tags) => {
    const before = get().items;
    const sequence = loadSeq;
    const next = before.map((it) => (it.id === id ? { ...it, tags: [...tags] } : it));
    // 乐观更新：标签面板点一下就关，等 IPC 回来再变会顿一下；失败回滚。
    set({ items: next });
    try {
      await getPlatform().items.setTags(id, tags);
    } catch (err) {
      // 写入失败时，禁止用旧快照覆盖后续查询的结果。
      if (sequence === loadSeq) set({ items: before });
      get().toast(errorText(err), 'error');
    }
  },

  setItemFolder: async (id, folderId) => {
    const before = get().items;
    const sequence = loadSeq;
    /**
     * ★ 这里只改本地那一条的 folderId，**不**按当前筛选把它摘掉。
     * 原因：按文件夹筛选时，「改完可能已不属于当前筛选」要靠主进程广播的 itemsChanged
     * 触发重载来收敛；本地抢先摘行会在写失败回滚时出现「行已经不见了又冒回来」的闪烁，
     * 而且筛选条件（尤其是 null=未归类）与 folderId 的对应关系不该在渲染层再复制一份。
     */
    set({
      items: before.map((it) =>
        it.id === id ? { ...it, folderId: folderId === null ? undefined : folderId } : it,
      ),
    });
    try {
      await getPlatform().items.setFolder(id, folderId);
    } catch (err) {
      // 写入失败时，禁止用旧快照覆盖后续查询的结果。
      if (sequence === loadSeq) set({ items: before });
      get().toast(errorText(err), 'error');
    }
  },

  applyTagsBulk: async (entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    const before = get().items;
    const patch = new Map(entries.map((e) => [e.id, e.tags] as const));
    // 乐观更新（与 setItemTags 同一套）：向导里点了「应用本批」就先把主列表里同 id 的
    // 行改掉（tags 空数组按 DTO 语义写成 undefined=无标签）；主列表当前多半不在未归类
    // 筛选下，patch 落不到任何行也无害。
    set({
      items: before.map((it) => {
        const tags = patch.get(it.id);
        if (tags === undefined) return it;
        return tags.length > 0 ? { ...it, tags: [...tags] } : { ...it, tags: undefined };
      }),
    });
    try {
      const applied = await getPlatform().items.applyTagsBulk(entries);
      // 未归类计数变了（打上标签的行离开了未归类集合），入口按钮的 N 要跟着走。
      void get().loadUntaggedCount();
      return applied;
    } catch (err) {
      // 回滚走重拉而不是本地快照：主进程 normalizeTags 可能已改写个别标签，
      // 本地快照拼不出真值（成功路径上主进程也会广播 itemsChanged 触发 load，同样收敛）。
      await get().load();
      get().toast(errorText(err), 'error');
      return 0;
    }
  },

  loadUntaggedCount: async () => {
    try {
      set({ untaggedCount: await getPlatform().items.count({ untagged: true }) });
    } catch {
      // ★ 与 loadFolders 同一考虑：计数只是入口按钮的提示，拉不到就保持现值，
      //   绝不能因为一个数字挡住整理页。
    }
  },

  listUntagged: (q) => {
    // ★ 直通不兜错：向导要区分「真的没有了」与「拉取失败」，吞掉异常会把失败当完成态。
    return getPlatform().items.list({ untagged: true, limit: q.limit, offset: q.offset });
  },

  suggestTagsByAi: async (itemId) => {
    try {
      // ★ 现场补拉一次：store 的 aiProviders 只在 bindClipStore 里拉过一次，
      //   用户刚在设置里存完 Key 就回到弹窗时，本地还是旧列表（全是 hasKey=false）。
      //   多一次 listProviders 比「配好了却说没配」便宜得多。
      if (get().aiProviders.every((p) => !p.hasKey)) await get().loadAiProviders();

      const provider = get().aiProviders.find((p) => p.hasKey);
      // 没有可用模型不是异常：界面自己决定怎么提示（这里静默返回空数组）。
      if (provider === undefined) return [];

      const text = await getPlatform().items.getText(itemId);
      if (text.trim() === '') return [];

      const result = await getPlatform().ai.assist({ providerId: provider.id, action: 'tags', text });
      return parseTagSuggestions(result.text);
    } catch (err) {
      // ★ 不 toast：标签建议只是锦上添花，弹个错会打断用户正在做的整理；
      //   控制台留一行，出问题时还能顺着查。
      console.warn('[ai] 标签建议失败：' + errorText(err));
      return [];
    }
  },

  togglePin: async (id) => {
    const before = get().items;
    const sequence = loadSeq;
    const next = before.map((it) => (it.id === id ? { ...it, pinned: !it.pinned } : it));
    // 乐观更新：星标立刻翻面、收藏项立刻置顶；失败再回滚。
    set({ items: sortItems(next) });
    try {
      await getPlatform().items.togglePin(id);
    } catch (err) {
      // 写入失败时，禁止用旧快照覆盖后续查询的结果。
      if (sequence === loadSeq) set({ items: before });
      get().toast(errorText(err), 'error');
    }
  },

  remove: async (id) => {
    const ids = Array.isArray(id) ? id : [id];
    if (ids.length === 0) return;
    const before = get().items;
    const sequence = loadSeq;
    const gone = new Set(ids);
    const kept = get().selectedIds.filter((x) => !gone.has(x));
    set({
      items: before.filter((it) => !gone.has(it.id)),
      // 删除是本地已确定的减法：同步减总数，否则状态栏会停在旧数字直到下次 load。
      total: Math.max(0, get().total - ids.length),
      selectedIds: kept,
      selectedId: kept[0] ?? null,
    });
    try {
      for (const one of ids) await getPlatform().items.remove(one);
    } catch (err) {
      // 写入失败时，禁止用旧快照覆盖后续查询的结果。
      if (sequence === loadSeq) set({ items: before });
      get().toast(errorText(err), 'error');
      return;
    }
    // ★ 只在**全部删成功**后才开撤销窗口：中途抛错已回滚，那些行还在列表里，
    //   此时给「撤销」会撤出个空操作，用户会以为撤销坏了。
    get().armUndo(ids);
  },

  armUndo: (ids) => {
    if (ids.length === 0) return;
    clearUndoWindow();
    set({ lastDeletedIds: [...ids] });
    const { text, tone } = removeToast(ids.length);
    get().toast(text, tone, {
      label: UNDO_LABEL,
      onClick: () => {
        void get().undoRemove();
      },
    });
    undoWindowTimer = setTimeout(() => {
      undoWindowTimer = null;
      // 窗口过期只清撤销能力，不回收提示条本身（它由 toast 自己的 TTL 管）。
      set({ lastDeletedIds: [] });
    }, TOAST_TTL_MS);
    unref(undoWindowTimer);
  },

  undoRemove: async () => {
    const ids = get().lastDeletedIds;
    if (ids.length === 0) return;
    // 先收起窗口再恢复：连点两次「撤销」不应该把同一批 restore 两遍。
    clearUndoWindow();
    let restored = 0;
    let failed = 0;
    try {
      const platform = getPlatform();
      for (const one of ids) {
        // restore 失败是**结果**不是异常（同内容已在列表 → ok:false）。
        const result = await platform.items.restore(one);
        if (result.ok) restored += 1;
        else failed += 1;
      }
    } catch (err) {
      get().toast(errorText(err), 'error');
      return;
    }
    await get().load();
    const { text, tone } = undoToast(restored, failed);
    get().toast(text, tone);
  },

  openTrash: async () => {
    set({ view: 'trash' });
    await get().loadTrash();
  },

  loadMoreTrash: async () => {
    const { trashLoading, trashItems, trashTotal } = get();
    if (trashLoading) return;
    const offset = nextTrashOffset(trashItems.length, trashTotal);
    if (offset === null) return;
    set({ trashLoading: true });
    try {
      const next = await getPlatform().items.trashList({ limit: TRASH_PAGE_SIZE, offset });
      // 逐页追加；万一主进程在两次请求之间又删了行导致同一 id 回来，按 id 去重。
      const seen = new Set(get().trashItems.map((it) => it.id));
      set({
        trashItems: [...get().trashItems, ...next.filter((it) => !seen.has(it.id))],
        trashLoading: false,
      });
    } catch (err) {
      set({ trashLoading: false });
      get().toast(errorText(err), 'error');
    }
  },

  restoreFromTrash: async (id) => {
    try {
      const result = await getPlatform().items.restore(id);
      if (result.ok) {
        await get().loadTrash();
        // 恢复成功会广播 itemsChanged，但那只驱动主列表；这里主动补一次 load，
        // 让用户在回收站里就能看到主列表数字已经变了（不用等切回列表）。
        await get().load();
        get().toast('已恢复 1 条', 'ok');
        return;
      }
      // ★ duplicate / missing 时**不能**把这条从回收站列表里摘掉：
      //   主进程恢复失败、没有广播 itemsChanged，这一行仍在回收站里，摘掉就是骗人。
      //   duplicate 的提示由主进程 toast 过了（main.ts 的 items:restore 分支），这里不重复。
      if (result.reason !== 'duplicate') {
        get().toast(result.reason === 'missing' ? '这条已经不在回收站里了' : '恢复失败，请重试', 'warn');
        await get().loadTrash();
      }
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  purgeFromTrash: async (id) => {
    try {
      await getPlatform().items.purge([id]);
      await get().loadTrash();
      // 硬删也动了主列表（回收站行本就不在主列表里，但总数/预算可能变），顺手对齐一次。
      await get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  emptyTrash: async () => {
    try {
      const result = await getPlatform().items.emptyTrash();
      set({ trashItems: [], trashTotal: 0 });
      await get().loadTrash();
      await get().load();
      if (result.removed > 0) get().toast('已清空回收站（' + result.removed + ' 条）', 'ok');
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  removeSelected: async () => {
    const ids = get().selectedIds;
    if (ids.length === 0) return;
    await get().remove(ids);
  },

  pasteSelected: async (plain = false) => {
    if (get().pastingId !== null) return;
    while (get().queryPending) await get().flushQuery();
    const { selectedId, items } = get();
    const id = selectedId ?? items[0]?.id;
    if (id) await get().pasteItem(id, plain);
  },

  pasteItem: async (id, plain = false) => {
    if (get().pastingId !== null) return;
    while (get().queryPending) await get().flushQuery();
    const item = get().items.find((entry) => entry.id === id);
    if (!item || get().pastingId !== null) return;
    if (plain && item.kind === 'image') {
      get().toast('所选记录没有可粘贴的纯文本', 'warn');
      return;
    }
    if (get().selectedId !== id) get().select(id);
    await get().runPaste({
      itemId: id,
      send: () => plain ? getPlatform().items.pastePlain(id) : getPlatform().items.paste(id),
    });
  },

  runPaste: async (request) => {
    if (get().pastingId !== null) return { ok: false, reason: 'send-failed' };
    const { itemId, fromStack } = request;
    const keepPanel = get().mode !== 'main' || get().pasteStack.active;
    retryRequest = null;
    set({ pastingId: itemId ?? 'text', pasteBanner: null });
    try {
      let result: PasteResult;
      try {
        result = await request.send();
      } catch (err) {
        retryRequest = request;
        const text = '粘贴失败，请重试。' + errorText(err);
        set({ pasteBanner: { text, tone: 'error', itemId } });
        get().toast(text, 'error');
        return { ok: false, reason: 'send-failed' };
      }
      const hint = pasteToast(result);
      if (!result.ok) {
        retryRequest = request;
        const text = result.reason === 'elevated' ? hint.text + '，请按 Ctrl+V'
          : result.reason === 'no-target' ? '未能自动贴回目标窗口，' + hint.text : hint.text;
        set({ pasteBanner: { text, tone: hint.tone, itemId } });
        // 全文与 OCR 浮层可能挡住主列表的横幅。
        if (!request.handlesToast) get().toast(text, hint.tone);
        return result;
      }
      if (fromStack && itemId) set({ pasteStack: removeQueueItem(get().pasteStack, itemId) });
      if (itemId) get().flashItem(itemId);
      if (!request.handlesToast) get().toast(hint.text, hint.tone);
      request.onSuccess?.();
      if (!keepPanel && !fromStack && get().mode === 'main' && !get().pasteStack.active) {
        try {
          await getPlatform().app.hide();
        } catch {
          // 内容已经投递成功，窗口操作失败不能触发再次粘贴。
          get().toast('已粘贴，未能自动隐藏面板', 'warn');
        }
      }
      return result;
    } finally {
      set({ pastingId: null });
    }
  },

  dismissPasteBanner: () => {
    retryRequest = null;
    set({ pasteBanner: null });
  },

  retryPaste: async () => {
    if (retryRequest) await get().runPaste(retryRequest);
  },

  enqueueToStack: (ids) => {
    if (get().pastingId !== null) return;
    const next = enqueueItems(get().pasteStack, ids);
    if (next === get().pasteStack) return;
    if (retryRequest?.fromStack && peekNextItem(next) !== retryRequest.itemId) get().dismissPasteBanner();
    set({ pasteStack: next });
  },

  removeFromStack: (id) => {
    if (get().pastingId !== null) return;
    if (retryRequest?.fromStack && retryRequest.itemId === id) get().dismissPasteBanner();
    set({ pasteStack: removeQueueItem(get().pasteStack, id) });
  },

  togglePasteStackOrder: () => {
    if (get().pastingId !== null) return;
    if (retryRequest?.fromStack) get().dismissPasteBanner();
    set({ pasteStack: toggleStackOrder(get().pasteStack) });
  },

  pasteNextFromStack: async () => {
    const id = peekNextItem(get().pasteStack);
    if (!id || get().pastingId !== null) return;
    await get().runPaste({ itemId: id, fromStack: true, send: () => getPlatform().items.paste(id) });
  },

  skipNextFromStack: () => {
    if (get().pastingId !== null) return;
    if (retryRequest?.fromStack) get().dismissPasteBanner();
    set({ pasteStack: popNextItem(get().pasteStack).state });
  },

  clearStack: () => {
    if (get().pastingId !== null) return;
    if (retryRequest?.fromStack) get().dismissPasteBanner();
    set({ pasteStack: clearPasteStack() });
  },

  mergeSelected: async () => {
    const { selectedIds, items } = get();
    const chosen = items.filter((it) => selectedIds.includes(it.id));
    const skippedImages = chosen.filter((it) => it.kind === 'image').length;
    const texts = chosen.filter((it) => it.kind !== 'image');
    const pinned = texts.filter((it) => it.pinned).length;
    const eligible = texts.filter((it) => !it.pinned);

    // spec §7.5：去图片、去收藏后不足 2 条时什么都不做，只提示。
    if (eligible.length < 2) {
      const reason = skippedImages > 0 && texts.length < 2 ? 'images-skipped' : pinned > 0 ? 'pinned' : 'not-enough';
      const { text, tone } = mergeToast({ ok: false, reason }, chosen.length, skippedImages);
      get().toast(text, tone);
      return;
    }
    try {
      // 分隔符从 settings 读（v1.2 A3）：settings 里永远是过闸后的字符串，缺省也是 '\r\n'。
      const result = await getPlatform().items.mergeSelected(eligible.map((it) => it.id), get().settings.mergeSeparator);
      const { text, tone } = mergeToast(result, eligible.length, skippedImages);
      get().toast(text, tone);
      if (result.ok && result.id) {
        set({ selectedId: result.id, selectedIds: [result.id], mergeHint: null });
      }
      await get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  clearUnpinned: async () => {
    if (confirmTimer) {
      clearTimeout(confirmTimer);
      confirmTimer = null;
    }
    set({ confirmClear: false });
    try {
      await getPlatform().items.clearUnpinned();
      await get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  /**
   * 键盘 Ctrl+Delete 的两次确认（与设置页「再点一次确认」同一语义）。
   * 键盘路径没有按钮可以变字，所以第一次按下改成弹一条提示，3 秒内再按才真的清空。
   */
  pressClearUnpinned: () => {
    if (get().confirmClear) {
      void get().clearUnpinned();
      return;
    }
    set({ confirmClear: true });
    get().toast('再按一次 Ctrl+Delete 清空未收藏（3 秒内有效）', 'warn');
    if (confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => {
      confirmTimer = null;
      set({ confirmClear: false });
    }, CLEAR_CONFIRM_TTL_MS);
    unref(confirmTimer);
  },

  clearAll: async () => {
    try {
      await getPlatform().items.clearAll();
      await get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  exportAll: async () => {
    try {
      const result = await getPlatform().items.exportAll();
      if (result.ok) {
        get().toast('已导出到：' + (result.path ?? ''), 'ok');
        return;
      }
      // ★ 用户在保存对话框点「取消」不是失败：既没落盘也没出错，
      //   弹「导出失败」会让人以为出了故障。静默返回。
      if (result.cancelled) return;
      get().toast('导出失败：' + (result.reason ?? '未知原因'), 'warn');
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  // v1.2 E1：通用文本导出与 exportAll 同一套结果语义，逐行镜像（文案也共用），
  // 两边的行为差异将来只该来自产品决策，不该来自实现漂移。
  exportText: async (format) => {
    try {
      const result = await getPlatform().items.exportText(format);
      if (result.ok) {
        get().toast('已导出到：' + (result.path ?? ''), 'ok');
        return;
      }
      if (result.cancelled) return;
      get().toast('导出失败：' + (result.reason ?? '未知原因'), 'warn');
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  importAll: async () => {
    try {
      const result = await getPlatform().items.importAll();
      // 取消是正常操作，静默（与导出同一套语义）。
      if (result.cancelled) return;
      if (!result.ok) {
        get().toast('导入失败：' + (result.reason ?? '未知原因'), 'warn');
        return;
      }
      // ★ 成功时不 toast：主进程已经用 importSummaryText 报过「导入 N 条 / 跳过 M 条重复」，
      //   渲染层再弹一遍就是两条重复提示。这里只负责把新数据刷进列表。
      await get().load();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  updateSettings: async (patch) => {
    const before = get().settings;
    const merged = { ...before, ...patch };
    set({ settings: merged });
    applyTheme(merged);
    try {
      const saved = await getPlatform().settings.set(patch);
      set({ settings: saved });
      applyTheme(saved);
      if (patch.widgetSize !== undefined && patch.widgetSize !== before.widgetSize) {
        await getPlatform().app.setWidgetSize(saved.widgetSize);
      }
    } catch (err) {
      set({ settings: before });
      applyTheme(before);
      get().toast(errorText(err), 'error');
    }
  },

  setWidgetSize: async (px) => {
    await get().updateSettings({ widgetSize: px });
  },

  setGhost: async (minutes) => {
    try {
      const ghost = await getPlatform().ghost.set(minutes);
      set({ ghost });
      get().toast(minutes > 0 ? ghostOnToast(minutes) : GHOST_RESUME_TOAST, minutes > 0 ? 'warn' : 'ok');
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  tickGhost: () => {
    const ghost = get().ghost;
    if (!ghost.active || ghost.until === null) return;
    const remainingMs = Math.max(0, ghost.until - Date.now());
    if (remainingMs <= 0) {
      set({ ghost: { active: false, remainingMs: 0, until: null } });
      return;
    }
    set({ ghost: { active: true, remainingMs, until: ghost.until } });
  },

  loadWordCloud: async () => {
    try {
      set({ wordcloud: await getPlatform().wordcloud.today() });
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  exportWordCloud: async () => {
    try {
      const result = await getPlatform().wordcloud.exportPng();
      get().toast(result.ok ? '词云已导出' : '导出失败', result.ok ? 'ok' : 'warn');
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  setAutoStart: async (on) => {
    try {
      return await getPlatform().app.setAutoStart(on);
    } catch (err) {
      get().toast(errorText(err), 'error');
      return false;
    }
  },

  openDataFolder: async () => {
    try {
      await getPlatform().app.openDataFolder();
    } catch (err) {
      get().toast(errorText(err), 'error');
    }
  },

  toast: (text, tone = 'ok', action) => {
    const id = ++toastSeq;
    // action 只有给了才写进对象：否则 toEqual({id,text,tone}) 的既有断言会因为
    // 多出一个 action: undefined 而失败。
    set({ toasts: [...get().toasts, action ? { id, text, tone, action } : { id, text, tone }] });
    unref(
      setTimeout(() => {
        set({ toasts: get().toasts.filter((t) => t.id !== id) });
      }, TOAST_TTL_MS),
    );
  },

  pushToast: (text, tone) => get().toast(text, tone),

  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  setMergeHint: (hint) => set({ mergeHint: hint }),

  applyBurstHint: (ids, count) => {
    // 只保留还在列表里的 id（期间可能被删 / 被搜索过滤掉）。
    const known = new Set(get().items.map((it) => it.id));
    const kept = (Array.isArray(ids) ? ids : []).filter((id) => known.has(id));
    if (kept.length === 0) {
      set({ mergeHint: { count } });
      return;
    }
    set({ selectedIds: kept, selectedId: kept[0] ?? null, mergeHint: { count } });
  },
}));

/**
 * 把 store 接到平台事件上：条目变化、设置变化、幽灵状态变化、形态切换。
 * 返回取消订阅函数（组件卸载 / 单测清理时调用）。
 */
export function bindClipStore(): () => void {
  // 幂等：已经订阅过就返回同一个取消函数，避免同一次挂载重复订阅事件。
  if (unsubscribers.length > 0) return unbindClipStore;
  const platform = getPlatform();
  const set = useClipStore.setState;
  const get = useClipStore.getState;

  set({ capabilities: { ...platform.capabilities } });

  unsubscribers = [
    platform.items.onChanged(() => {
      void get().load();
      // 标签统计是 items.tags 的派生量：条目一变就可能多/少一个标签，
      // 不跟着刷新的话筛选面板会一直显示过期计数。
      void get().loadKnownTags();
    }),
    platform.settings.onChanged((settings) => {
      set({ settings });
      applyTheme(settings);
    }),
    platform.ghost.onChanged((ghost) => {
      const wasActive = get().ghost.active;
      set({ ghost });
      // 幽灵模式刚结束：提示"监听已恢复"（spec §11 第 28 条）。
      if (wasActive && !ghost.active) get().toast(GHOST_RESUME_TOAST, 'ok');
    }),
    platform.app.onMode((mode) => {
      set({ mode });
    }),
    platform.items.onBurstHint((hint) => {
      get().applyBurstHint(hint?.ids ?? [], hint?.count ?? 0);
    }),
    platform.app.onNavigate((target) => {
      // 托盘「设置…」与热键唤出：切视图；词云要先拉数据（spec §6.9）。
      set({ view: target });
      if (target === 'wordcloud') void get().loadWordCloud();
    }),
    // ★ 主进程主动推的提示（恢复遇重复 / 删盘失败 / 导入汇总）。
    //   放在 bindClipStore 而不是 App 的 useEffect 里：这里已经幂等
    //   （重复挂载返回同一个取消函数），挂两处会叠加监听、同一条提示弹两次。
    platform.app.onToast((t) => {
      get().pushToast(t?.message ?? '', appToastTone(t?.kind ?? 'info'));
    }),
  ];
  // 文件夹平表、标签统计与 AI 模型列表在首屏顺带拉一次（不 await：它们不该挡住列表渲染）。
  void get().loadFolders();
  void get().loadKnownTags();
  void get().loadAiProviders();
  return unbindClipStore;
}

/** 取消所有平台订阅。 */
export function unbindClipStore(): void {
  for (const off of unsubscribers) {
    try {
      off();
    } catch {
      // 取消订阅失败不应影响界面
    }
  }
  unsubscribers = [];
}

/**
 * 把当前主题写到 :root[data-theme]。
 * theme='auto' 时 CSS 的 prefers-color-scheme 会接管，这里只是把选择落成属性。
 */
export function applyStoredTheme(): void {
  applyTheme(useClipStore.getState().settings);
}
