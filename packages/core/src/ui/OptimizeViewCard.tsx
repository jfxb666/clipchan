import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { motion } from 'framer-motion';
import {
  Check, ChevronDown, ClipboardPaste, Copy, History, Pencil, RotateCcw, ShieldCheck, Sparkles, Square, Trash2, X,
} from 'lucide-react';
import type {
  AiProvider,
  OptimizeDelta,
  OptimizeHistoryEntry,
  OptimizeRequest,
  OptimizeResult,
  PasteResult,
} from '../types';
import type { ToastTone } from './toastText';
import { useRespectReducedMotion } from './motion';
import { aiErrorMessage } from './aiProviderForm';
import {
  DEFAULT_THINKING,
  OPTIMIZE_MODES,
  OPTIMIZE_THINKINGS,
  canRunOptimize,
  copyFailedToast,
  copiedToast,
  countPendingTokens,
  degradedHint,
  endStream,
  mergeDelta,
  providerRecipient,
  saveDraft,
  shouldSubmitOptimizeHotkey,
  splitPendingTokens,
  stoppedToast,
  takeDraft,
  takeDraftForSource,
  tryBeginOptimize,
} from './optimizeView';
import type { OptimizeDraft, OptimizeThinking } from './optimizeView';
import { emptyHistoryHint, historySceneLabel, historyTimeLabel, truncateForList } from './optimizeHistory';
import { pasteToast } from './toastText';
import { cn } from './util';

/**
 * 优化面板（计划 Task 7 Step 5）。
 * ★ 文件名带 ViewCard 后缀（与 AiProviderFormCard.tsx 同一处理）：纯函数模块
 *   optimizeView.ts 是计划钉死的路径（Step 1 的命令就是跑 optimizeView.spec.ts），
 *   而 "OptimizeView.tsx" 与它仅差大小写——在大小写不敏感的文件系统上 TS 会把两个
 *   名字解析成同一个文件（TS1149，且 './OptimizeView' 会被解析到 optimizeView.ts
 *   导致 TS2305），所以组件文件名必须与那个纯模块不同名。
 * 与 SettingsView 同风格：平台动作（scenes / optimize / copyAndPaste）与 provider 列表
 * 全部由 App 注入，组件自己不 getPlatform()，便于移动端复用与静态检查。
 *
 * 已配好的模型（providers）为空时不白屏，直接引导去设置页。
 *
 * ★ 用户实测反馈（本轮修复）：
 *   1. 慢模型单次优化 20-60 秒，等整段响应看着像卡死 —— 订阅主进程的流式增量，
 *      首字节先到、边收边显示（此时只读），结束后可切换到编辑状态。
 *   2. 预览给待确认占位着色，编辑用纯文本 textarea，两种操作都取 output 原文。
 *   3. 「复制」与「直接粘贴」原先是同一个动作 —— 「复制」只写剪贴板，
 *      「直接粘贴」才写剪贴板并贴回目标窗口。
 * 每次点「优化」生成一个 requestId，只接受它的增量（过期 delta 丢弃）。
 */
export interface OptimizeScene {
  id: string;
  name: string;
  description: string;
}

export interface OptimizeViewProps {
  /** 打开面板时带出的原文（store.optimizeSource）。 */
  source: string;
  /** 已保存的模型（Key 已掩码，渲染层拿不到明文）。 */
  providers: AiProvider[];
  /** 场景由主进程投影：只回 id / name / description（rules 不出主进程）。 */
  onScenes: () => Promise<OptimizeScene[]>;
  onOptimize: (req: OptimizeRequest) => Promise<OptimizeResult>;
  /** 写剪贴板并按 autoPaste / 目标可用性决定是否自动贴回（「直接粘贴」）。 */
  onCopyAndPaste: (text: string) => Promise<PasteResult>;
  /** 只写剪贴板、不贴回（「复制」）；由 App 注入 platform.clipboard.writeText。 */
  onCopyToClipboard: (text: string) => Promise<void>;
  /** 订阅主进程的流式增量（App 注入 ai.onOptimizeDelta）；返回值用于取消订阅。 */
  onOptimizeDelta: (cb: (delta: OptimizeDelta) => void) => () => void;
  /** 按 requestId 中断在途请求（App 注入 ai.cancelOptimize）；不传时只清本地状态。 */
  onCancel?: (requestId: string) => void;
  onToast: (text: string, tone?: ToastTone) => void;
  onGoSettings: () => void;
  /**
   * 优化历史（v0.5.0）。三个回调都可选：都不传时「历史」按钮根本不渲染，
   * 这样 v0.4 的调用方（含测试与移动端壳）不改一行也不会看到一个点不开的按钮。
   */
  onHistory?: () => Promise<OptimizeHistoryEntry[]>;
  onHistoryRemove?: (id: string) => Promise<void>;
  onHistoryClear?: () => Promise<void>;
}

const GHOST_BUTTON_CLASS =
  'inline-flex min-h-8 items-center justify-center gap-micro rounded-button px-tight text-[12px] font-medium text-ink-2 transition-colors enabled:hover:bg-surface-2 enabled:hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none';
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-9 items-center justify-center gap-[6px] rounded-button bg-primary px-snug text-[13px] font-semibold text-on-primary enabled:hover:opacity-90 enabled:active:opacity-80 disabled:cursor-not-allowed disabled:bg-primary-soft disabled:text-ink-2';
const SHEET_CLASS =
  'relative flex min-h-0 min-w-0 flex-col rounded-[16px] border border-line bg-surface px-base pb-base shadow-card';
const EDITOR_CLASS =
  'cc-scroll my-snug min-h-0 w-full flex-1 resize-none rounded-input bg-transparent text-[14px] leading-[1.8] text-ink placeholder:text-ink-3';
const PENDING_CLASS =
  'bg-[color:var(--cc-pending-bg,var(--cc-accent-soft))] text-[color:var(--cc-pending-fg,var(--cc-danger))]';

function Skeleton() {
  return (
    <div className="flex flex-col gap-snug py-snug" aria-hidden>
      {[92, 78, 84, 60].map((width) => (
        <div key={width} className="h-[10px] rounded-button bg-surface-2 motion-safe:animate-pulse" style={{ width: width + '%' }} />
      ))}
    </div>
  );
}

function StudioSelect({ className, ...props }: ComponentPropsWithoutRef<'select'>) {
  return (
    <div className={cn('relative min-w-0 max-w-full', className)}>
      <select
        {...props}
        className="block h-[34px] w-full cursor-pointer appearance-none truncate rounded-full border border-line bg-surface-2 pl-snug pr-8 text-[12px] font-medium text-ink enabled:hover:border-line-strong focus:border-primary disabled:cursor-not-allowed disabled:opacity-60"
      />
      <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-snug top-1/2 -translate-y-1/2 text-ink-2" />
    </div>
  );
}

/** 模式和思维各有自己的滑块，切换时仅移动底托，文字和点击区留在原位。 */
function StudioPicker<T extends string>({
  label, options, value, onChange, title,
}: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  title?: (key: T) => string;
}) {
  const slider = useId();
  const reduced = useRespectReducedMotion();
  return (
    <div role="group" aria-label={label} className="flex max-w-full items-center rounded-full bg-surface-2 p-[3px]">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          title={title?.(option.key)}
          onClick={() => onChange(option.key)}
          className={cn(
            'relative min-h-7 rounded-full px-[10px] text-[12px] font-medium transition-colors motion-reduce:transition-none',
            value === option.key ? 'text-primary' : 'text-ink-2 hover:text-ink',
          )}
        >
          {value === option.key ? (
            <motion.span
              aria-hidden
              initial={false}
              layoutId={reduced ? undefined : slider}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-0 rounded-full bg-surface shadow-edge"
            />
          ) : null}
          <span className="relative tracking-[1px]">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

function ModePicker({ value, onChange }: { value: OptimizeRequest['mode']; onChange: (mode: OptimizeRequest['mode']) => void }) {
  return <StudioPicker label="提示词类型" options={OPTIMIZE_MODES} value={value} onChange={onChange} />;
}

function ThinkingPicker({
  value,
  onChange,
}: {
  value: OptimizeThinking;
  onChange: (thinking: OptimizeThinking) => void;
}) {
  return (
    <StudioPicker
      label="思维模式"
      options={OPTIMIZE_THINKINGS}
      value={value}
      onChange={onChange}
      title={(key) => key === 'poteto'
        ? '先深挖根因、做减法、列反例与验证证据，不灌空话'
        : '按所选场景的常规方法论改写'}
    />
  );
}

/** 预览只渲染文本节点，模型返回的标签同样作为普通文本处理。 */
function ResultPreview({ text, loading }: { text: string; loading: boolean }) {
  const parts = useMemo(() => splitPendingTokens(text), [text]);
  return (
    <div
      role="region"
      aria-label="优化结果预览"
      tabIndex={0}
      className="cc-scroll my-snug min-h-0 flex-1 select-text overflow-y-auto whitespace-pre-wrap rounded-input text-[14px] leading-[1.8] text-ink [overflow-wrap:anywhere]"
    >
      {/* 留下零宽的括号文本，手动框选复制预览时也能保留原始标记。 */}
      {parts.map((part, index) => part.pending ? (
        <Fragment key={index}>
          <span className="text-[0px]">[</span>
          <mark className={cn(PENDING_CLASS, 'inline-block max-w-full rounded-button px-[6px] text-[13px] font-medium')}>
            {part.text.slice(1, -1)}
          </mark>
          <span className="text-[0px]">]</span>
        </Fragment>
      ) : part.text)}
      {loading ? <span aria-hidden className="ml-[2px] inline-block h-4 w-[2px] bg-primary align-middle motion-safe:animate-pulse" /> : null}
    </div>
  );
}

function ChangeNotes({ notes }: { notes: string[] }) {
  return (
    <details className="group mb-snug shrink-0 border-t border-line pt-tight" aria-label="优化改动说明">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-[6px] rounded-button text-[12px] font-medium text-ink-2 hover:text-ink">
        改动说明
        <span className="rounded-full bg-surface-2 px-[6px] tabular-nums">{notes.length}</span>
        <ChevronDown size={13} aria-hidden className="group-open:rotate-180 motion-safe:transition-transform" />
      </summary>
      <ul className="cc-scroll mt-micro flex max-h-[min(12vh,88px)] flex-wrap gap-[6px] overflow-y-auto pb-tight pr-snug">
        {notes.map((note, index) => (
          <li
            key={index}
            className="max-w-full select-text rounded-button bg-primary-soft px-tight py-micro text-[12px] leading-[1.6] text-ink [overflow-wrap:anywhere]"
          >
            {note.replace(/^[-•]\s+/, '')}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function OptimizeView({
  source,
  providers,
  onScenes,
  onOptimize,
  onCopyAndPaste,
  onCopyToClipboard,
  onOptimizeDelta,
  onCancel,
  onToast,
  onGoSettings,
  onHistory,
  onHistoryRemove,
  onHistoryClear,
}: OptimizeViewProps) {
  const openedSource = useRef<string | null>(null);
  const [draftSource, setDraftSource] = useState<string | null>(null);
  const [previousDraft, setPreviousDraft] = useState<OptimizeDraft | null>(null);
  const [scenes, setScenes] = useState<OptimizeScene[]>([]);
  const [sceneId, setSceneId] = useState('');
  const [sceneFailed, setSceneFailed] = useState(false);
  const [mode, setMode] = useState<OptimizeRequest['mode']>('user');
  const [thinking, setThinking] = useState<OptimizeThinking>(DEFAULT_THINKING);
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '');
  const [text, setText] = useState(source);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  /** 优化后的文本：流式期间是增量预览（只读），结束后是最终结果（可改后再复制）。 */
  const [output, setOutput] = useState('');
  const [editing, setEditing] = useState(false);
  const pendingCount = useMemo(() => countPendingTokens(output), [output]);
  /** 结果提示：独立于 result 存活（那个对象只活在一次请求里，草稿恢复时已经没有它了）。 */
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** 在途请求的 requestId：只认它的增量，过期请求的 delta 一律丢弃。 */
  const activeRequest = useRef<string | null>(null);
  /** 历史抽屉：只在调用方给了 onHistory 时才可能打开（按钮也不渲染）。 */
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyButton = useRef<HTMLButtonElement>(null);
  const historyDrawer = useRef<HTMLDivElement>(null);
  const historyClose = useRef<HTMLButtonElement>(null);
  const historyId = useId();
  const [history, setHistory] = useState<OptimizeHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  /** 「清空全部」的二次确认：就地变成「确认清空 / 取消」，不弹原生对话框。 */
  const [historyConfirming, setHistoryConfirming] = useState(false);

  // 窄窗口中两张纸上下排列，抽屉可能完全在首屏之外。
  useLayoutEffect(() => {
    if (!historyOpen) return;
    historyDrawer.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    historyClose.current?.focus({ preventScroll: true });
  }, [historyOpen]);

  // 场景目录：主进程投影，失败时把错误摊在工具条上，不静默留个空下拉。
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await onScenes();
        if (!alive) return;
        setScenes(list);
        setSceneId((prev) => (prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? '')));
        setSceneFailed(false);
      } catch {
        if (!alive) return;
        setScenes([]);
        setSceneId('');
        setSceneFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [onScenes]);

  // 模型列表由 App 维护：删掉当前选中的模型后要落到还存在的第一个，避免拿着空 id 去优化。
  useEffect(() => {
    setProviderId((prev) => (providers.some((p) => p.id === prev) ? prev : (providers[0]?.id ?? '')));
  }, [providers]);

  // 流式增量：订阅主进程，只接受在途请求（requestId 匹配）的那条。
  // 返回值就是取消函数——切换视图会卸载本组件，清理由此完成（App 只注入订阅入口）。
  useEffect(() => {
    return onOptimizeDelta((delta) => {
      setOutput((prev) => mergeDelta(prev, delta, activeRequest.current));
    });
  }, [onOptimizeDelta]);

  function showDraft(draft: OptimizeDraft | null): void {
    activeRequest.current = null;
    setDraftSource(draft?.source ?? source);
    setText(draft?.input ?? source);
    setOutput(draft?.output ?? '');
    setEditing(false);
    setNotes(draft?.output ? draft.notes : []);
    setMode(draft?.mode ?? 'user');
    setThinking(draft?.thinking ?? DEFAULT_THINKING);
    setProviderId(providers.find((p) => p.id === draft?.providerId)?.id ?? providers[0]?.id ?? '');
    setSceneId(
      draft && (!scenes.length || scenes.some((s) => s.id === draft.sceneId))
        ? draft.sceneId
        : (scenes[0]?.id ?? ''),
    );
    setResult(null);
    setError(null);
    setLoading(false);
    setHistoryOpen(false);
    setHistoryConfirming(false);
  }

  // 提交后、显示前才消费草稿。StrictMode 重放或模型列表刷新都不能再次覆盖正在编辑的内容。
  useLayoutEffect(() => {
    if (openedSource.current === source) return;
    openedSource.current = source;
    const { restored, previous } = takeDraftForSource(source);
    setPreviousDraft(previous);
    showDraft(restored);
  }, [source]);

  // 切走就丢的状态全部落进草稿：输入、场景、模式、思维、模型、已生成结果与提示。
  useLayoutEffect(() => {
    if (draftSource === null) return;
    saveDraft({ source: draftSource, sceneId, mode, thinking, providerId, input: text, output, notes }, previousDraft);
  }, [draftSource, sceneId, mode, thinking, providerId, text, output, notes, previousDraft]);

  function restorePreviousDraft(): void {
    if (!previousDraft || historyOpen || activeRequest.current !== null) return;
    // 交换草稿，允许用户找回恢复操作之前的输入，不会自动发起请求。
    setPreviousDraft(takeDraft());
    showDraft(previousDraft);
  }

  const degraded = result ? degradedHint(result.degraded) : null;
  const changeNotes = degraded ? notes.filter((note) => note !== degraded) : notes;
  const provider = providers.find((p) => p.id === providerId);
  const recipient = provider ? providerRecipient(provider) : undefined;
  const runContext = {
    text,
    loading,
    historyOpen,
    hasModel: Boolean(provider?.id && provider.model?.trim()),
    hasScene: sceneId !== '' && scenes.some((s) => s.id === sceneId),
  };
  const canRun = canRunOptimize(runContext);

  async function run(): Promise<void> {
    if (!canRun) return;
    const stream = tryBeginOptimize(activeRequest);
    if (!stream) return;
    setOutput(stream.text);
    setEditing(false);
    setResult(null);
    setNotes([]);
    setError(null);
    setLoading(true);
    try {
      const res = await onOptimize({ providerId, text, sceneId, mode, thinking, requestId: stream.requestId });
      if (activeRequest.current !== stream.requestId) return; // 途中换了记录 / 已被停止：这次结果作废
      setResult(res);
      setOutput(res.optimized);
      setNotes(res.notes);
    } catch (err) {
      if (activeRequest.current !== stream.requestId) return;
      // 失败不白屏：把结构化错误翻成中文摊在右栏，原结果保留可重试。
      setError(aiErrorMessage(err));
    } finally {
      if (activeRequest.current === stream.requestId) {
        // ★ 收尾即作废在途 id：结束后迟到的增量不能再追加到（此时可编辑的）最终文本上。
        activeRequest.current = endStream();
        setLoading(false);
      }
    }
  }

  /**
   * 「停止」：通知主进程按 requestId 中断，再就地收尾。
   * ★ 先作废在途 id（endStream）再置 loading=false：迟到的增量与结果都不会再落到
   *   已经保留下来、且马上变成可编辑的文本上。
   */
  function stop(): void {
    const requestId = activeRequest.current;
    if (requestId === null) return;
    onCancel?.(requestId);
    activeRequest.current = endStream();
    setLoading(false);
    const toast = stoppedToast();
    onToast(toast.text, toast.tone);
  }

  /** 「复制」：只写剪贴板，不贴回目标窗口（★ 与「直接粘贴」拆分，原先是同一个动作）。 */
  async function copyOut(): Promise<void> {
    if (output === '') return;
    try {
      await onCopyToClipboard(output);
      const toast = copiedToast();
      onToast(toast.text, toast.tone);
    } catch (err) {
      // 剪贴板写失败也要出声，不假装复制成功。
      const toast = copyFailedToast(err);
      onToast(toast.text, toast.tone);
    }
  }

  /** 「直接粘贴」：写剪贴板 + 按 autoPaste / 目标可用性决定是否贴回（由主进程判断）。 */
  async function copyAndPasteOut(): Promise<void> {
    if (output === '') return;
    const res = await onCopyAndPaste(output);
    const toast = pasteToast(res);
    onToast(toast.text, toast.tone);
  }

  /**
   * 拉历史。失败不白屏：抽屉里留空列表 + 一条中文提示，同时用 toast 出声，
   * 因为抽屉可能是半遮挡的，用户未必盯着它看。
   */
  async function loadHistory(): Promise<void> {
    if (onHistory === undefined) return;
    setHistoryLoading(true);
    try {
      setHistory(await onHistory());
    } catch {
      setHistory([]);
      onToast('读取优化历史失败，请重试', 'warn');
    } finally {
      setHistoryLoading(false);
    }
  }

  function toggleHistory(): void {
    if (historyOpen) {
      setHistoryOpen(false);
      setHistoryConfirming(false);
      historyButton.current?.focus();
      return;
    }
    setHistoryOpen(true);
    setHistoryConfirming(false);
    void loadHistory();
  }

  /** 点一条历史：原文 / 结果 / 场景 / 模式一起还原，再把上一次请求的残留清掉。 */
  function applyHistory(entry: OptimizeHistoryEntry): void {
    setDraftSource(entry.source);
    setText(entry.source);
    setOutput(entry.output);
    setEditing(false);
    setSceneId(entry.sceneId);
    setMode(entry.mode);
    setResult(null);
    setNotes([]);
    setError(null);
    setHistoryOpen(false);
    setHistoryConfirming(false);
  }

  async function removeHistory(id: string): Promise<void> {
    if (onHistoryRemove === undefined) return;
    try {
      await onHistoryRemove(id);
      await loadHistory();
    } catch {
      onToast('删除历史记录失败，请重试', 'warn');
    }
  }

  async function clearHistory(): Promise<void> {
    if (onHistoryClear === undefined) return;
    try {
      await onHistoryClear();
      setHistoryConfirming(false);
      await loadHistory();
    } catch {
      onToast('清空历史失败，请重试', 'warn');
    }
  }

  return (
    <section
      aria-label="提示词优化"
      className="cc-scroll flex min-h-0 min-w-0 flex-1 flex-col gap-snug overflow-y-auto px-base pb-base pt-snug [container-type:inline-size] min-[860px]:px-comfortable"
    >
      <div
        className="flex shrink-0 flex-wrap items-center gap-tight rounded-[12px] border border-line p-tight"
        style={{ backgroundColor: 'color-mix(in srgb, var(--cc-surface-2) 60%, transparent)' }}
      >
        <StudioSelect
          value={sceneId}
          onChange={(event) => setSceneId(event.target.value)}
          className="flex-[1_1_110px]"
          title={scenes.find((s) => s.id === sceneId)?.description ?? ''}
          aria-label="优化场景"
        >
          {scenes.length === 0 ? <option value="">{sceneFailed ? '场景加载失败' : '加载场景中…'}</option> : null}
          {scenes.map((scene) => (
            <option key={scene.id} value={scene.id} title={scene.description}>
              {scene.name}
            </option>
          ))}
        </StudioSelect>
        <ModePicker value={mode} onChange={setMode} />
        <ThinkingPicker value={thinking} onChange={setThinking} />
        <StudioSelect
          value={providerId}
          disabled={loading}
          onChange={(event) => setProviderId(event.target.value)}
          className="flex-[1_1_132px]"
          title={recipient}
          aria-label="优化模型"
        >
          {providers.length === 0 ? <option value="">未配置模型</option> : null}
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.name + ' · ' + provider.model}
            </option>
          ))}
        </StudioSelect>
        {sceneFailed ? <span role="alert" className="text-[12px] text-danger">场景加载失败，重开面板再试</span> : null}
      </div>

      {providers.length === 0 ? (
        <div className={cn(SHEET_CLASS, 'min-h-[180px] flex-1 items-center justify-center gap-snug')}>
          <p className="text-[13px] text-ink-2">请先在设置里添加 AI 模型</p>
          <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={onGoSettings}>
            去设置
          </button>
        </div>
      ) : (
        <div className="grid min-h-[780px] flex-1 grid-cols-1 grid-rows-[340px_minmax(0,1fr)] gap-[15px] [@container(min-width:580px)]:min-h-[344px] [@container(min-width:580px)]:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] [@container(min-width:580px)]:grid-rows-1">
          <div className={SHEET_CLASS}>
            <div className="flex min-h-[50px] shrink-0 flex-wrap items-center justify-between gap-tight border-b border-line py-tight">
              <h2 className="flex items-center gap-[6px] text-[14px] font-semibold text-ink">
                <Pencil size={15} aria-hidden className="text-primary" />
                原文
              </h2>
              {onHistory !== undefined ? (
                <button
                  ref={historyButton}
                  type="button"
                  className={GHOST_BUTTON_CLASS}
                  aria-expanded={historyOpen}
                  aria-controls={historyOpen ? historyId : undefined}
                  disabled={loading}
                  onClick={toggleHistory}
                >
                  <History size={15} aria-hidden />
                  优化历史
                </button>
              ) : null}
            </div>
            <textarea
              aria-label="原文"
              aria-keyshortcuts="Control+Enter"
              aria-describedby={provider ? 'optimize-send-notice' : undefined}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (!shouldSubmitOptimizeHotkey(event.nativeEvent, runContext)) return;
                event.preventDefault();
                event.stopPropagation();
                void run();
              }}
              placeholder={
                thinking === 'poteto' || sceneId === 'poteto'
                  ? '写下需求或报错，土豆姐思维会追问根因，精简表述，补充反例和验证方法。'
                  : '输入要优化的提示词，或在这里修改原文。'
              }
              className={EDITOR_CLASS}
            />
            {previousDraft ? (
              <button type="button" className={cn(GHOST_BUTTON_CLASS, 'mb-micro self-start')} disabled={loading || historyOpen} onClick={restorePreviousDraft}>
                <RotateCcw size={13} aria-hidden />
                恢复上份草稿
              </button>
            ) : null}
            {provider ? (
              <p
                id="optimize-send-notice"
                title={recipient}
                className="mb-snug flex shrink-0 items-center gap-[6px] rounded-button bg-surface-2 px-[10px] py-tight text-[12px] leading-[1.55] text-ink-2"
              >
                <ShieldCheck size={14} className="shrink-0 text-primary" aria-hidden />
                <span className="cc-scroll max-h-[62px] min-w-0 overflow-y-auto">
                  将发送当前原文至 <strong className="block break-all font-medium text-ink">{recipient}</strong>
                </span>
              </p>
            ) : null}
            {loading ? (
              <button
                type="button"
                className={cn(PRIMARY_BUTTON_CLASS, PENDING_CLASS)}
                title="停止并保留已生成的文本"
                onClick={stop}
              >
                <Square size={13} fill="currentColor" aria-hidden />
                停止生成
              </button>
            ) : (
              <div className="flex shrink-0 flex-wrap items-center gap-tight">
                <kbd className="rounded-[7px] border border-line bg-surface-2 px-[6px] py-[2px] font-mono text-[11px] text-ink-2">Ctrl+Enter</kbd>
                <button
                  type="button"
                  className={cn(PRIMARY_BUTTON_CLASS, 'flex-1 whitespace-nowrap')}
                  disabled={!canRun}
                  aria-describedby={provider ? 'optimize-send-notice' : undefined}
                  onClick={() => void run()}
                >
                  <Sparkles size={15} aria-hidden />
                  优化
                </button>
              </div>
            )}
          </div>

          <div className={SHEET_CLASS}>
            <div className={cn('flex min-h-0 flex-1 flex-col', historyOpen && 'invisible')}>
              <div className="flex min-h-[50px] shrink-0 flex-wrap items-center gap-tight border-b border-line py-tight">
                <h2 className="flex items-center gap-[6px] text-[14px] font-semibold text-ink">
                  <Sparkles size={16} aria-hidden className="text-primary" />
                  优化结果
                </h2>
                {pendingCount > 0 && !error ? (
                  <span className={cn(PENDING_CLASS, 'rounded-full px-tight py-[3px] text-[12px] font-medium tabular-nums')}>
                    还有 {pendingCount} 处待确认
                  </span>
                ) : null}
                {loading ? (
                  <span role="status" className="ml-auto text-[12px] text-primary">优化中…</span>
                ) : !error && (output || editing) ? (
                  <button
                    type="button"
                    className={cn(GHOST_BUTTON_CLASS, 'ml-auto min-h-7')}
                    onClick={() => setEditing(!editing)}
                  >
                    {editing ? <Check size={14} aria-hidden /> : <Pencil size={13} aria-hidden />}
                    {editing ? '完成' : '编辑'}
                  </button>
                ) : null}
              </div>
              {degraded ? (
                <p role="status" className={cn(PENDING_CLASS, 'mt-tight shrink-0 rounded-button px-tight py-micro text-[12px]')}>
                  {degraded}
                </p>
              ) : null}
              {error !== null ? (
                <p role="alert" className="cc-scroll min-h-0 flex-1 select-text overflow-y-auto py-snug text-[13px] leading-[1.7] text-danger [overflow-wrap:anywhere]">
                  {error}
                </p>
              ) : loading && output === '' ? (
                <div className="min-h-0 flex-1 overflow-hidden"><Skeleton /></div>
              ) : !loading && (editing || output === '') ? (
                <textarea
                  aria-label="优化后"
                  autoFocus={editing}
                  value={output}
                  onFocus={() => setEditing(true)}
                  onChange={(event) => setOutput(event.target.value)}
                  placeholder="优化结果会显示在这里。你可以编辑后再复制或直接粘贴。"
                  className={EDITOR_CLASS}
                />
              ) : (
                <ResultPreview text={output} loading={loading} />
              )}

              {!editing && changeNotes.length > 0 ? <ChangeNotes notes={changeNotes} /> : null}
              <div className="flex shrink-0 flex-wrap items-center gap-tight">
                <button type="button" className={GHOST_BUTTON_CLASS} disabled={!canRun} aria-describedby="optimize-send-notice" onClick={() => void run()}>
                  <RotateCcw size={13} aria-hidden />
                  重试
                </button>
                <button
                  type="button"
                  className={cn(GHOST_BUTTON_CLASS, 'min-h-9 flex-1 whitespace-nowrap bg-surface-2 text-ink enabled:hover:bg-primary-soft')}
                  disabled={output === ''}
                  onClick={() => void copyOut()}
                >
                  <Copy size={14} aria-hidden />
                  复制
                </button>
                <button
                  type="button"
                  className={cn(PRIMARY_BUTTON_CLASS, 'flex-[1.3] whitespace-nowrap')}
                  disabled={output === ''}
                  onClick={() => void copyAndPasteOut()}
                >
                  <ClipboardPaste size={15} aria-hidden />
                  直接粘贴
                </button>
              </div>
            </div>

            {/* 历史抽屉：盖在「优化后」这一栏上而不是新开一层浮层——点一条就是为了把它填回这栏。 */}
            {historyOpen ? (
              <div
                ref={historyDrawer}
                id={historyId}
                role="region"
                aria-label="优化历史"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  event.preventDefault();
                  event.stopPropagation();
                  toggleHistory();
                }}
                className="absolute inset-0 z-10 flex min-h-0 flex-col overflow-hidden rounded-[16px] bg-surface"
              >
                <div className="flex shrink-0 items-center justify-between gap-snug border-b border-line px-base py-tight">
                  <span className="text-[14px] font-semibold text-ink">优化历史</span>
                  <button
                    ref={historyClose}
                    type="button"
                    title="关闭优化历史"
                    aria-label="关闭优化历史"
                    onClick={toggleHistory}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:text-ink"
                  >
                    <X size={13} aria-hidden />
                  </button>
                </div>

                <div className="cc-scroll min-h-0 flex-1 overflow-y-auto px-[6px] py-tight">
                  {historyLoading ? (
                    <Skeleton />
                  ) : history.length === 0 ? (
                    <p className="px-snug py-comfortable text-center text-[13px] text-ink-3">{emptyHistoryHint()}</p>
                  ) : (
                    <ul className="flex flex-col gap-[2px]">
                      {history.map((entry) => (
                        <li key={entry.id} className="flex items-start gap-[2px]">
                          <button
                            type="button"
                            onClick={() => applyHistory(entry)}
                            className="min-w-0 flex-1 rounded-button px-snug py-[5px] text-left transition-colors hover:bg-surface-2"
                          >
                            <span className="flex items-center gap-[6px] text-[12px] tabular-nums text-ink-3">
                              <span className="shrink-0">{historyTimeLabel(entry.createdAt)}</span>
                              <span className="truncate">{historySceneLabel(entry, scenes)}</span>
                            </span>
                            <span className="mt-[2px] block truncate text-[13px] leading-[1.6] text-ink-2">
                              {truncateForList(entry.source)}
                            </span>
                          </button>
                          {/* 删除是逐项的，所以不放进主按钮里：误点主按钮会替换掉当前原文，误点删除只是少一条历史。 */}
                          {onHistoryRemove !== undefined ? (
                            <button
                              type="button"
                              title="删除这条历史"
                              onClick={() => void removeHistory(entry.id)}
                              className="mt-[3px] flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:text-danger"
                            >
                              <Trash2 size={12} aria-hidden />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {onHistoryClear !== undefined && history.length > 0 ? (
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-tight border-t border-line px-snug py-tight">
                    {historyConfirming ? (
                      <>
                        <span className="text-[12px] text-danger">清空后不可恢复</span>
                        <button
                          type="button"
                          className="min-h-8 rounded-button px-snug py-[3px] text-[12px] text-danger hover:bg-surface-2"
                          onClick={() => void clearHistory()}
                        >
                          确认清空
                        </button>
                        <button
                          type="button"
                          className={GHOST_BUTTON_CLASS}
                          onClick={() => setHistoryConfirming(false)}
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={cn(GHOST_BUTTON_CLASS, 'text-danger enabled:hover:text-danger')}
                        onClick={() => setHistoryConfirming(true)}
                      >
                        清空全部
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
