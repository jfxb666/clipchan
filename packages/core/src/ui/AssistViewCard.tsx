import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Copy, FileText, LoaderCircle, Play, Save, Send, Sparkles, X } from 'lucide-react';
import type { AiProvider, AssistRequest, AssistResult, CustomAction } from '../types';
import { getPlatform } from '../platform/adapter';
import { aiErrorMessage } from './aiProviderForm';
import { popMotion, useRespectReducedMotion } from './motion';
import {
  ASSIST_ACTION_OPTIONS,
  ASSIST_LANG_OPTIONS,
  assistNeedsLang,
  assistRunLabel,
  assistSendNotice,
  assistStatusOf,
  defaultTargetLang,
  degradedHint,
  truncateSource,
} from './assistView';
import { customPromptSummary } from './customActions';
import { cn } from './util';

/**
 * 剪贴板 AI 助手面板（v1.0.0 第 ⑤ 项）。
 * 把原来的「提示词优化」扩成右键通用 AI 操作：翻译 / 总结 / 改写 / 解释 / 提取要点，
 * 外加设置里固化的自定义动作（v1.2 D1）。
 *
 * ★ 文件名带 ViewCard 后缀（与 OptimizeViewCard.tsx 同一处理）：纯逻辑模块
 *   assistView.ts 与 "AssistView.tsx" 只差大小写，大小写不敏感的文件系统上 TS 会把
 *   两个名字解析成同一个文件（TS1149）。
 *
 * 与 SettingsView / OptimizeView 同风格：provider 列表与执行动作由 App 注入。
 * ★ 唯一例外（v1.2 D1）：自定义动作列表在挂载时自己经 getPlatform() 读一次——
 *   它是只读快照（面板每次打开都重新挂载），不需要走 App 的全局状态，App.tsx 不必为此接线。
 */
export interface AssistViewProps {
  /** 原文（打开面板时由调用方从记录里取全文本）。 */
  source: string;
  /** 可用的 AI provider（主进程是唯一事实来源）。 */
  providers: AiProvider[];
  /** 执行一次。 */
  onAssist: (req: AssistRequest) => Promise<AssistResult>;
  /** 复制到剪贴板（不粘贴）。 */
  onCopyToClipboard: (text: string) => void;
  /** 把结果存成一条新记录。 */
  onSaveAsItem: (text: string) => void;
  onToast: (message: string, kind?: 'info' | 'warn' | 'error') => void;
  onClose: () => void;
  /** 去设置页配 Key。 */
  onGoSettings: () => void;
}

const SELECT_CLASS =
  'min-h-8 min-w-0 max-w-full rounded-button border border-line bg-surface-2 px-tight text-[12px] font-medium text-ink focus:border-primary';
const GHOST_BUTTON_CLASS =
  'inline-flex min-h-9 items-center justify-center gap-[6px] rounded-button bg-surface-2 px-snug text-[13px] font-medium text-ink transition-colors enabled:hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none';
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-9 items-center justify-center gap-[6px] rounded-button bg-primary px-snug text-[13px] font-semibold text-on-primary enabled:hover:opacity-90 enabled:active:opacity-80 disabled:cursor-not-allowed disabled:bg-primary-soft disabled:text-ink-2';
const SHEET_CLASS =
  'relative flex min-h-0 min-w-0 flex-col rounded-[16px] border border-line bg-surface px-base pb-base shadow-card';
const HEADING_CLASS =
  'flex min-h-[50px] shrink-0 items-center gap-[6px] border-b border-line text-[14px] font-semibold text-ink';

/** 默认选第一个配好 Key 的 provider；都没有就落到第一个，再没有就是空串。 */
function initialProviderId(providers: AiProvider[]): string {
  const withKey = providers.find((provider) => provider.hasKey);
  return withKey?.id ?? providers[0]?.id ?? '';
}

/** 空列表兜底：读不到（非 Electron / 手机端）就显示空态提示，不打扰用户。 */
const EMPTY_CUSTOM_ACTIONS: CustomAction[] = [];

export function AssistView({
  source,
  providers,
  onAssist,
  onCopyToClipboard,
  onSaveAsItem,
  onToast,
  onClose,
  onGoSettings,
}: AssistViewProps) {
  const [providerId, setProviderId] = useState(() => initialProviderId(providers));
  // P3 动效层（a 项）：助手页入场弹出。动机：从列表切进助手页是视图层级的切换，
  //   200ms 的 POP_IN 让「进来了一个工作面板」有方向感。★ 只做入场不做退场：
  //   这是整页视图切换（不是浮层），退场动画会让新旧两页同时占位（布局跳变）
  //   或让新页等 150ms 才出现——面板是秒开工具，两种代价都不划算。
  //   reduced-motion 时 popMotion 退化为直接落位。
  const reduced = useRespectReducedMotion();
  const actionSlider = useId();
  const [action, setAction] = useState<AssistRequest['action']>('translate');
  /** 自定义动作的选中 id；null = 选中的是内置动作（与 action 互斥，两态只活一个）。 */
  const [customId, setCustomId] = useState<string | null>(null);
  /** 目标语言：只在翻译时渲染，切换动作时保留原值（用户切回来还在）。 */
  const [targetLang, setTargetLang] = useState(() => defaultTargetLang(source));
  const [extra, setExtra] = useState('');
  const [result, setResult] = useState<AssistResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const activeRequest = useRef<symbol | null>(null);
  /**
   * 自定义动作列表：null = 还没读到（不渲染那一组，避免闪「空态提示」），
   * [] = 读到了但用户还没配（显示静默提示），有值 = 渲染按钮。
   */
  const [customActions, setCustomActions] = useState<CustomAction[] | null>(null);

  // provider 列表由 App 维护：删掉当前选中的那个之后要落到还存在的第一个。
  useEffect(() => {
    setProviderId((prev) => (providers.some((p) => p.id === prev) ? prev : initialProviderId(providers)));
  }, [providers]);

  // 自定义动作（v1.2 D1）：面板每次打开都重新挂载，挂载时读一次就够。
  // 读不到（浏览器预览 / 手机端如实 reject）就当空列表，走空态提示而不是报错。
  useEffect(() => {
    let alive = true;
    getPlatform()
      .ai.listCustomActions()
      .then((list) => {
        if (alive) setCustomActions(list);
      })
      .catch(() => {
        if (alive) setCustomActions(EMPTY_CUSTOM_ACTIONS);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 换一条记录重新打开面板：原文变了就把上一次的结果与语言猜测一起换掉。
  useEffect(() => {
    activeRequest.current = null;
    setResult(null);
    setError(null);
    setRunning(false);
    setTargetLang(defaultTargetLang(source));
  }, [source]);

  // Esc 关闭。★ 焦点在输入框里时不抢：用户可能只是想把输入框清掉/取消输入法候选。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const status = assistStatusOf(running, result, error);
  const degraded = result !== null ? degradedHint(result.degraded) : '';
  const provider = providers.find((p) => p.id === providerId);
  const sendNotice = assistSendNotice(provider, { custom: customId !== null, extra });
  const canRun = !running && Boolean(provider?.id && provider.model?.trim()) && source.trim() !== '';
  const resultText = result?.text ?? '';

  async function run(): Promise<void> {
    if (!canRun || activeRequest.current !== null) return;
    const request = Symbol();
    activeRequest.current = request;
    setResult(null);
    setError(null);
    setRunning(true);
    try {
      const custom = customId !== null ? (customActions?.find((c) => c.id === customId) ?? null) : null;
      // v1.2 D1：自定义动作与内置动作走同一条 runAssist 流水线（错误路径共用），
      // 只是请求里 action='custom' 且带上固化的提示词；targetLang / extra 都不往下传。
      const req: AssistRequest = custom
        ? { providerId, action: 'custom', text: source, custom: { name: custom.name, prompt: custom.prompt } }
        : { providerId, action, text: source };
      if (!custom) {
        // 只有翻译带目标语言；其余动作主进程会忽略，传了反而容易让人以为它生效了。
        if (assistNeedsLang(action)) req.targetLang = targetLang;
        const trimmedExtra = extra.trim();
        if (trimmedExtra !== '') req.extra = trimmedExtra;
      }
      const res = await onAssist(req);
      if (activeRequest.current === request) setResult(res);
    } catch (err) {
      if (activeRequest.current === request) setError(aiErrorMessage(err));
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setRunning(false);
      }
    }
  }

  function copyOut(): void {
    if (resultText === '') return;
    onCopyToClipboard(resultText);
    onToast('已复制到剪贴板', 'info');
  }

  function saveOut(): void {
    if (resultText.trim() === '') return;
    onSaveAsItem(resultText);
    onToast('已存为一条新记录', 'info');
  }

  return (
    <motion.div
      className="cc-scroll flex min-h-0 min-w-0 flex-1 flex-col gap-snug overflow-y-auto px-base pb-base pt-snug [container-type:inline-size] min-[860px]:px-comfortable"
      {...popMotion(reduced)}
    >
      <div className="flex shrink-0 items-center justify-between gap-tight">
        <h2 className="flex items-center gap-tight text-[22px] font-semibold text-ink">
          <Sparkles size={22} className="text-primary" aria-hidden />
          AI 助手
        </h2>
        <button
          type="button"
          title="关闭（Esc）"
          aria-label="关闭 AI 助手"
          onClick={onClose}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2 hover:bg-surface hover:text-ink"
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      {providers.length > 0 ? (
        <div className="flex shrink-0 flex-wrap items-center gap-tight rounded-[16px] border border-line bg-surface p-tight shadow-card">
          <select
            value={providerId}
            disabled={running}
            onChange={(event) => setProviderId(event.target.value)}
            className={cn(SELECT_CLASS, 'flex-[1_1_132px] truncate')}
            aria-label="AI 服务"
          >
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name + ' · ' + provider.model}
              </option>
            ))}
          </select>

          <div role="group" aria-label="内置动作" className="flex max-w-full flex-wrap items-center rounded-[16px] bg-surface-2 p-[3px]">
            {ASSIST_ACTION_OPTIONS.map((option) => {
              const selected = customId === null && action === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  title={option.hint}
                  disabled={running}
                  aria-pressed={selected}
                  onClick={() => {
                    setAction(option.id);
                    setCustomId(null);
                  }}
                  className={cn(
                    'relative min-h-7 rounded-full px-[10px] text-[12px] font-medium transition-colors motion-reduce:transition-none',
                    selected ? 'text-primary' : 'text-ink-2 enabled:hover:text-ink',
                  )}
                >
                  {selected ? (
                    <motion.span
                      aria-hidden
                      initial={false}
                      layoutId={reduced ? undefined : actionSlider}
                      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-full bg-surface shadow-card"
                    />
                  ) : null}
                  <span className="relative">{option.name}</span>
                </button>
              );
            })}
          </div>

          {customId === null && assistNeedsLang(action) ? (
            <select
              value={targetLang}
              disabled={running}
              onChange={(event) => setTargetLang(event.target.value)}
              className={SELECT_CLASS}
              aria-label="目标语言"
            >
              {ASSIST_LANG_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          ) : null}

          {customActions === null ? null : customActions.length === 0 ? (
            <p className="w-full px-tight pb-micro text-[12px] text-ink-3">在设置 → AI 自定义动作里添加你的专属动作</p>
          ) : (
            <div role="group" aria-label="自定义动作" className="cc-scroll flex w-full items-center gap-[6px] overflow-x-auto border-t border-line px-micro pb-micro pt-tight">
              {customActions.map((custom) => (
                <button
                  key={custom.id}
                  type="button"
                  title={customPromptSummary(custom.prompt)}
                  disabled={running}
                  aria-pressed={customId === custom.id}
                  onClick={() => setCustomId(custom.id)}
                  className={cn(
                    'min-h-7 shrink-0 rounded-full px-snug text-[12px] font-medium transition-colors motion-reduce:transition-none',
                    customId === custom.id ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-ink-2 enabled:hover:text-ink',
                  )}
                >
                  {custom.name}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <div className="grid min-h-[780px] flex-1 grid-cols-1 grid-rows-[340px_minmax(0,1fr)] gap-[15px] [@container(min-width:580px)]:min-h-[344px] [@container(min-width:580px)]:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] [@container(min-width:580px)]:grid-rows-1">
        <section className={SHEET_CLASS}>
          <h3 className={HEADING_CLASS}>
            <FileText size={16} className="text-primary" aria-hidden />
            原文预览
          </h3>
          <p className="cc-scroll my-snug min-h-0 flex-1 select-text overflow-y-auto whitespace-pre-wrap text-[14px] leading-[1.8] text-ink [overflow-wrap:anywhere]">
            {truncateSource(source)}
          </p>

          {providers.length > 0 ? (
            <>
              {customId === null ? (
                <input
                  value={extra}
                  disabled={running}
                  onChange={(event) => setExtra(event.target.value)}
                  placeholder="额外要求（可选）"
                  className="min-h-9 min-w-0 rounded-input border border-line bg-transparent px-[10px] text-[13px] text-ink placeholder:text-ink-3 focus:border-primary"
                  aria-label="额外要求"
                />
              ) : (
                <p className="text-[12px] text-ink-3">提示词在设置 → AI 自定义动作里维护</p>
              )}
              <p
                id="assist-send-notice"
                title={sendNotice}
                className="cc-scroll my-snug flex max-h-[94px] shrink-0 items-start gap-[6px] overflow-y-auto rounded-button bg-surface-2 px-[10px] py-tight text-[12px] leading-[1.55] text-ink"
              >
                <Send size={14} aria-hidden className="mt-[2px] shrink-0 text-primary" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{sendNotice}</span>
              </p>
              <button
                type="button"
                className={PRIMARY_BUTTON_CLASS}
                disabled={!canRun}
                aria-describedby="assist-send-notice"
                onClick={() => void run()}
              >
                {running ? <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden /> : <Play size={14} aria-hidden />}
                {assistRunLabel(running)}
              </button>
            </>
          ) : null}
        </section>

        <section className={SHEET_CLASS}>
          <h3 className={HEADING_CLASS}>
            <Sparkles size={16} className="text-primary" aria-hidden />
            处理结果
          </h3>
          {providers.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-snug">
              <p className="text-[13px] text-ink-2">{sendNotice}</p>
              <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={onGoSettings}>
                去设置
              </button>
            </div>
          ) : status === 'error' && error !== null ? (
            <>
              <p role="alert" className="cc-scroll my-snug min-h-0 flex-1 select-text overflow-y-auto text-[13px] leading-[1.7] text-danger [overflow-wrap:anywhere]">
                {error}
              </p>
              <button type="button" className={GHOST_BUTTON_CLASS} disabled={!canRun} aria-describedby="assist-send-notice" onClick={() => void run()}>
                重试
              </button>
            </>
          ) : status === 'running' ? (
            <p role="status" className="flex flex-1 items-center justify-center gap-tight text-[13px] font-medium text-primary">
              {assistRunLabel(running)}
            </p>
          ) : status === 'done' ? (
            <>
              {degraded !== '' ? (
                <p role="status" className="mt-tight shrink-0 rounded-button bg-[color:var(--cc-pending-bg,var(--cc-accent-soft))] px-tight py-micro text-[12px] leading-[1.6] text-[color:var(--cc-pending-fg,var(--cc-danger))]">
                  {degraded}
                </p>
              ) : null}
              <pre className="cc-scroll my-snug min-h-0 flex-1 select-text overflow-y-auto whitespace-pre-wrap font-sans text-[14px] leading-[1.8] text-ink [overflow-wrap:anywhere]">
                {resultText}
              </pre>
              <div className="flex shrink-0 flex-wrap items-center gap-tight">
                <button type="button" className={cn(GHOST_BUTTON_CLASS, 'flex-1')} disabled={resultText === ''} onClick={copyOut}>
                  <Copy size={14} aria-hidden />
                  复制
                </button>
                <button type="button" className={cn(PRIMARY_BUTTON_CLASS, 'flex-1 whitespace-nowrap')} disabled={resultText.trim() === ''} onClick={saveOut}>
                  <Save size={14} aria-hidden />
                  存为记录
                </button>
              </div>
            </>
          ) : (
            <p className="py-snug text-[14px] leading-[1.8] text-ink-3">选好动作后点「开始」</p>
          )}
        </section>
      </div>
    </motion.div>
  );
}
