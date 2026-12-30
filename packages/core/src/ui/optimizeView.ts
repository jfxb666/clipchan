import type { AiProvider } from '../types';
import type { KeyEventLike } from './keymap';
import type { ToastTone } from './toastText';

/**
 * 优化面板的纯函数与常量（计划 Task 7 Step 2，并按用户实测反馈扩充）。
 * 仓库无 jsdom / testing-library（§2 约束），组件不可测，
 * 因此面板里所有可测逻辑都放进这个不依赖 React 的模块。
 */

export interface OptimizeMode {
  key: 'user' | 'system';
  label: string;
}

/** 两种优化目标：改写用户的提示词，或产出一份 system 提示词。 */
export const OPTIMIZE_MODES: OptimizeMode[] = [
  { key: 'user', label: '用户提示词' },
  { key: 'system', label: '系统提示词' },
];

export type OptimizeThinking = 'standard' | 'poteto';

export interface OptimizeThinkingOption {
  key: OptimizeThinking;
  label: string;
}

/** 思维透镜选项：默认启用土豆姐（Poteto / pstack）思维。 */
export const OPTIMIZE_THINKINGS: OptimizeThinkingOption[] = [
  { key: 'poteto', label: '土豆姐思维' },
  { key: 'standard', label: '标准' },
];

export const DEFAULT_THINKING: OptimizeThinking = 'poteto';

// 仅匹配闭合、单行的占位符。流式文本中未闭合的左括号不能吞掉下一处标记。
const PENDING_TOKEN = /\[待确认(?:[：:][^[\]\r\n]+)?\]/g;

/** 只拆分预览，保留原始括号、换行与空白。拼回各段即为复制和贴回的正文。 */
export function splitPendingTokens(text: string): { text: string; pending: boolean }[] {
  const parts: { text: string; pending: boolean }[] = [];
  let start = 0;
  for (const match of text.matchAll(PENDING_TOKEN)) {
    if (start < match.index) parts.push({ text: text.slice(start, match.index), pending: false });
    parts.push({ text: match[0], pending: true });
    start = match.index + match[0].length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), pending: false });
  return parts;
}

export function countPendingTokens(text: string): number {
  return text.match(PENDING_TOKEN)?.length ?? 0;
}

/** 只展示实际主机名，地址中的用户信息、端口、路径、参数和片段都不进界面。 */
export function providerEndpointHost(baseUrl: string | null | undefined): string {
  const invalid = '服务地址无效，请检查配置';
  const url = baseUrl?.trim() ?? '';
  // URL 会把 https:///path 纠正为带主机的地址，不能把路径误当作主机展示。
  if (!/^https?:\/\/[^/?#\s]/i.test(url) || /[\\\r\n\t]/.test(url)) return invalid;
  try {
    return new URL(url).hostname || invalid;
  } catch {
    return invalid;
  }
}

export function providerRecipient(provider: Pick<AiProvider, 'name' | 'model' | 'baseUrl'>): string {
  return [provider.name, provider.model, providerEndpointHost(provider.baseUrl)].join(' · ');
}

export interface OptimizeRunContext {
  text: string;
  hasModel: boolean;
  hasScene: boolean;
  historyOpen: boolean;
  loading: boolean;
}

/** 按钮、重试和原文框快捷键共用同一套提交条件。 */
export function canRunOptimize(ctx: OptimizeRunContext): boolean {
  return !ctx.loading && !ctx.historyOpen && ctx.hasModel && ctx.hasScene && ctx.text.trim() !== '';
}

export function shouldSubmitOptimizeHotkey(event: KeyEventLike, ctx: OptimizeRunContext): boolean {
  return (
    event.key === 'Enter' &&
    event.ctrlKey === true &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.repeat &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    canRunOptimize(ctx)
  );
}

/**
 * 模型没按约定格式返回时，引擎会把全文直接采用并置 degraded。
 * 这里给出给用户看的中文提示；正常解析时为 null（不显示黄条）。
 */
export function degradedHint(degraded: boolean): string | null {
  return degraded ? '模型未按格式输出，已直接采用全文' : null;
}

/** 传入的 crypto 面（宿主上就是 globalThis.crypto，测试里可注入）。 */
export interface CryptoLike {
  randomUUID?: () => string;
}

function defaultCrypto(): CryptoLike | null {
  return (globalThis as { crypto?: CryptoLike }).crypto ?? null;
}

/** 本地兜底序号的模块内计数：同一毫秒内连续生成也保证不重复。 */
let fallbackSeq = 0;

/**
 * 生成一次优化请求的 requestId。
 * 优先 `crypto.randomUUID()`；宿主不给（无 crypto / 抛错 / 返回空串）时退回
 * 时间戳 + 递增序号 + 随机串的本地实现——**必须给得出 id**，否则「优化」按钮
 * 会因为没有 requestId 而整个失效（不假装成功，也不静默失灵）。
 */
export function newRequestId(cryptoLike: CryptoLike | null = defaultCrypto()): string {
  if (cryptoLike && typeof cryptoLike.randomUUID === 'function') {
    try {
      const id = cryptoLike.randomUUID();
      if (typeof id === 'string' && id !== '') return id;
    } catch {
      // 落到下面的本地实现。
    }
  }
  fallbackSeq += 1;
  return (
    'req-' +
    Date.now().toString(36) +
    '-' +
    fallbackSeq.toString(36) +
    '-' +
    Math.random().toString(36).slice(2, 8)
  );
}

/** 一次优化请求的流式预览状态。 */
export interface OptimizeStream {
  /** 在途请求的 requestId；面板只用匹配它的增量。 */
  requestId: string;
  /** 已收到的预览文本。 */
  text: string;
}

/** 一条流式增量（与主进程 ai.onOptimizeDelta 投影的形状一致）。 */
export interface OptimizeDeltaLike {
  requestId: string;
  text: string;
}

/** 点「优化」/「重试」：清空上一次的预览，并把在途请求换成新的 requestId。 */
export function beginStream(requestId: string): OptimizeStream {
  return { requestId, text: '' };
}

/** React 提交 loading 前也可能再次触发 run，先同步占用在途请求。 */
export function tryBeginOptimize(activeRequest: { current: string | null }): OptimizeStream | null {
  if (activeRequest.current !== null) return null;
  const stream = beginStream(newRequestId());
  activeRequest.current = stream.requestId;
  return stream;
}

/**
 * requestId 形状校验：非空字符串且不含空白字符。
 * 增量是跨进程投影过来的，形状不对（空串 / 缺字段 / 非字符串）就当过期数据丢弃，
 * 既不抛错也不写进预览——否则界面上会混进来源不明的文本。
 */
export function isValidRequestId(id: unknown): id is string {
  return typeof id === 'string' && id !== '' && !/\s/.test(id);
}

/**
 * 流式文本合并规则：只接受在途请求（activeRequestId）的增量，按到达顺序追加；
 * 过期请求的 delta（用户已经重新点了优化）一律丢弃，返回原文本。
 */
export function mergeDelta(prev: string, delta: OptimizeDeltaLike, activeRequestId: string | null): string {
  if (!isValidRequestId(activeRequestId)) return prev;
  if (!isValidRequestId(delta.requestId) || delta.requestId !== activeRequestId) return prev;
  return prev + delta.text;
}

/**
 * 请求收尾：清空在途 requestId。
 * 结束后迟到的增量一律丢弃，不会追加到用户正在编辑的最终文本上。
 */
export function endStream(): null {
  return null;
}

/**
 * 优化面板的草稿：面板切走会被卸载（App 条件渲染），已输入的原文、场景、模式、
 * 模型与已生成结果靠它续上。模块级状态——同一次会话里只有一块面板。
 */
export interface OptimizeDraft {
  /** 打开面板时的原文：用来判断草稿属于哪条记录。 */
  source: string;
  sceneId: string;
  mode: 'user' | 'system';
  thinking?: OptimizeThinking;
  providerId: string;
  /** 「原文」框里用户改过的内容（可能与 source 不同）。 */
  input: string;
  /** 已生成的结果，流式期间的半成品也算。 */
  output: string;
  notes: string[];
}

// 仅在会话内保留当前与可手动切回的上一份。打开设置等临时切页不应吞掉恢复入口。
let draft: { current: OptimizeDraft; previous: OptimizeDraft | null } | null = null;

/**
 * 入参是组件状态，形状不对（非对象 / 字段类型不符）就整份忽略：
 * 宁可少恢复一点，也不把脏数据摊到面板上，更不抛错打断渲染。
 */
function sanitizeDraft(raw: unknown): OptimizeDraft | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const { source, sceneId, mode, providerId, input, output } = value;
  if (typeof source !== 'string' || typeof sceneId !== 'string' || typeof providerId !== 'string') return null;
  if (typeof input !== 'string' || typeof output !== 'string') return null;
  if (mode !== 'user' && mode !== 'system') return null;
  let thinking: OptimizeThinking | undefined;
  if ('thinking' in value && value.thinking !== undefined) {
    if (value.thinking !== 'standard' && value.thinking !== 'poteto') return null;
    thinking = value.thinking;
  }
  const notesValue = value.notes;
  if (!Array.isArray(notesValue)) return null;
  const notes: string[] = [];
  for (const note of notesValue as unknown[]) {
    if (typeof note !== 'string') return null;
    notes.push(note);
  }
  return {
    source,
    sceneId,
    mode,
    ...(thinking === undefined ? {} : { thinking }),
    providerId,
    input,
    output,
    notes,
  };
}

/** 存草稿：脏入参被忽略（已有草稿保持不变）。 */
export function saveDraft(d: OptimizeDraft, previous?: OptimizeDraft | null): void {
  const clean = sanitizeDraft(d);
  if (clean === null) return;
  draft = { current: clean, previous: sanitizeDraft(previous) };
}

/** 取出并清空：草稿只恢复一次，免得下次挂载把更旧的内容又盖回来。 */
export function takeDraft(): OptimizeDraft | null {
  const current = draft?.current ?? null;
  draft = null;
  if (current === null) return null;
  return { ...current, notes: [...current.notes] };
}

/** 侧栏空来源或同一条记录可直接续写，另一条记录的草稿只能由用户主动恢复。 */
export function takeDraftForSource(source: string): {
  restored: OptimizeDraft | null;
  previous: OptimizeDraft | null;
} {
  const previous = draft?.previous ?? null;
  const saved = takeDraft();
  if (saved && source !== '' && saved.source !== source) {
    return { restored: previous?.source === source ? previous : null, previous: saved };
  }
  return { restored: saved, previous };
}

export function clearDraft(): void {
  draft = null;
}

/** 「复制」成功后的固定文案：只写剪贴板，不贴回目标窗口。 */
export const COPIED_TOAST = '已复制到剪贴板';

/** 复制失败的中文提示（默认文案；原因单独拼在冒号后）。 */
export const COPY_FAILED_TOAST = '复制失败，请重试';

export function copiedToast(): { text: string; tone: ToastTone } {
  return { text: COPIED_TOAST, tone: 'ok' };
}

/** 失败原因：Error / 字符串取原文，其它类型不把 undefined 摊给用户。 */
function failureDetail(err: unknown): string {
  if (err instanceof Error) return err.message.trim();
  if (typeof err === 'string') return err.trim();
  return '';
}

export function copyFailedToast(err: unknown): { text: string; tone: ToastTone } {
  const detail = failureDetail(err);
  return { text: detail === '' ? COPY_FAILED_TOAST : COPY_FAILED_TOAST + '：' + detail, tone: 'error' };
}

/** 用户主动「停止」不是失败，色调用 ok。 */
export const STOPPED_TOAST = '已停止';

export function stoppedToast(): { text: string; tone: ToastTone } {
  return { text: STOPPED_TOAST, tone: 'ok' };
}
