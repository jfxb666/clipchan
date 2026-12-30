import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ImageOff, X } from 'lucide-react';
import { HIGHLIGHT_MAX_CHARS, guessLanguage, highlightToHtml, shouldHighlight } from './codeHighlight';
import { highlightSegments } from './highlight';
import { editTextActions } from './textEdit';
import { fadeMotion, popMotion, useRespectReducedMotion } from './motion';
import { cn } from './util';
import { localImageUrl, splitCodeLines, viewerContentState } from './viewer';

/** 搜索命中片段样式：与 ClipCard 的 HIT_CLASS 同一套（accent-soft 底衬），改要两处一起改。 */
const HIT_CLASS = 'rounded-sm bg-accent-soft px-0.5 font-semibold text-ink';
const ACTION_CLASS =
  'min-h-[34px] rounded-button border border-line bg-surface px-snug py-micro text-[12px] font-medium text-ink-2 hover:border-line-strong hover:text-ink motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-60';

/** 只读搜索高亮与列表用同一个分词函数，原文交给 React 转义。 */
export function PreviewText({ text, term = '' }: { text: string; term?: string }) {
  if (!term.trim()) return <>{text}</>;
  return (
    <>
      {highlightSegments(text, term).map((segment, index) =>
        segment.hit ? (
          <mark key={index} className={HIT_CLASS}>{segment.text}</mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}

const LANGUAGE_LABELS: Record<string, string> = {
  javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java', csharp: 'C#',
  cpp: 'C++', go: 'Go', rust: 'Rust', json: 'JSON', xml: 'XML', css: 'CSS', bash: 'Bash', sql: 'SQL',
};

/** 行号独立于原文。整段高亮保留跨行注释和字符串，横向滚动时行号固定在左边。 */
export const CodePreview = memo(function CodePreview({
  text,
  term = '',
  language,
}: {
  text: string;
  term?: string;
  language?: string;
}) {
  const [expandedText, setExpandedText] = useState<string | null>(null);
  // 搜索命中可能位于截断处之后。搜索时展开全文，退出搜索后恢复原来的范围。
  const expanded = expandedText === text || term.trim() !== '';
  const { lines, totalLines, truncated } = useMemo(
    () => splitCodeLines(text, expanded ? Number.MAX_SAFE_INTEGER : undefined),
    [text, expanded],
  );
  const visible = lines.join('\n');
  const syntax = language || guessLanguage(text.slice(0, HIGHLIGHT_MAX_CHARS)) || 'javascript';
  // 搜索时只用 <mark>，不能把已高亮的 HTML 再切成搜索片段。
  const html = shouldHighlight('code', text, term) ? highlightToHtml(visible, syntax) : null;
  const label = Object.hasOwn(LANGUAGE_LABELS, syntax) ? LANGUAGE_LABELS[syntax] : syntax;
  return (
    <div className="min-w-0 overflow-hidden rounded-button border border-line bg-surface">
      <div className="flex items-center justify-between gap-tight border-b border-line px-snug py-tight text-[11px]">
        <span className="truncate rounded-full bg-badge-code px-tight py-[2px] font-semibold text-ink-2">
          {label}
        </span>
        <span className="shrink-0 tabular-nums text-ink-3">{totalLines} 行</span>
      </div>
      <pre
        tabIndex={0}
        aria-label="代码预览"
        className="cc-scroll flex max-h-[52vh] overflow-auto whitespace-pre py-snug font-mono text-[13px] leading-[21px] text-ink [font-variant-ligatures:none] [tab-size:2] focus-visible:outline-offset-[-2px]"
        style={{ backgroundColor: 'var(--cc-code-bg, var(--cc-surface-2))' }}
      >
        <span
          aria-hidden
          className="cc-line-number sticky left-0 min-w-[3ch] shrink-0 select-none border-r border-line bg-inherit px-tight text-right tabular-nums text-ink-3"
        >
          {lines.map((_, index) => index + 1).join('\n')}
        </span>
        {html !== null ? (
          <code className="cc-hljs shrink-0 select-text px-snug" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <code className="shrink-0 select-text px-snug font-mono">
            <PreviewText text={visible} term={term.replace(/\r\n?/g, '\n')} />
          </code>
        )}
      </pre>
      {truncated ? (
        <button
          type="button"
          className="w-full border-t border-line px-tight py-tight text-[12px] font-medium tabular-nums text-primary hover:bg-primary-soft focus-visible:outline-offset-[-2px]"
          onClick={() => setExpandedText(text)}
        >
          仅显示前 {lines.length} 行，展开全部 {totalLines} 行
        </button>
      ) : null}
    </div>
  );
});

export interface TextViewerProps {
  open: boolean;
  title: string;
  /** 即使原图 URL 读取失败也保留图片模式。 */
  kind?: 'text' | 'image';
  /** 取全文失败后回退到卡片摘要，仅供阅读。 */
  partial?: boolean;
  text?: string;
  imageUrl?: string;
  loading?: boolean;
  /** 指定代码语言。省略时按内容推断，普通文字保留正文排版。 */
  language?: string;
  /**
   * v1.2 C2：当前搜索词（App 传 store 的 q 原文，与列表卡片同源同规则）。
   * 非空时只读态走 highlightSegments 的命中高亮、hljs 分支整体让位（铁律二：
   * 两套 HTML 叠在一起会互相转义破坏）；空串/不传 = 无搜索态，行为与旧版完全一致。
   */
  term?: string;
  onCopy?: (text: string) => void;
  /**
   * v1.2 A2：把编辑后的内容交给 App 走 pasteText 通道粘贴。
   * ★ 历史条目不可变——编辑只是浮层里的暂存态，粘贴的是修改后内容，不回写历史；
   *   成功后关浮层由 App 决定（失败保持打开，用户改完可重试）。
   */
  onPasteText?: (text: string) => void;
  /** v1.2 A2：把编辑后的内容存为片段（App 复用片段库的 saveSnippet 流程）；不传则隐藏该按钮。 */
  onSaveAsSnippet?: (text: string) => void;
  onClose: () => void;
}

/**
 * 全文 / 大图浮层。旧调用方省略 kind 时从 imageUrl 推断模式。
 * 破图用占位文案替代 <img> 的裂图标：缩略图生成失败时裂图标比一句提示更难懂。
 */
export function TextViewer({
  open,
  title,
  kind,
  partial,
  text,
  imageUrl,
  loading,
  language,
  term = '',
  onCopy,
  onPasteText,
  onSaveAsSnippet,
  onClose,
}: TextViewerProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // ★ 历史条目不可变——编辑只是浮层里的暂存态：粘贴/存片段用的是「修改后的内容」，
  //   不回写历史条目本体；「取消编辑」直接丢弃暂存。
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // P3 动效层（a 项）：浮层进出 spring。动机：浮层是「盖上来」的层级切换，进出都有
  //   动画才不会显得突兀；scrim 淡入淡出、面板 POP_IN（scale 0.96→1，200ms house 曲线）。
  //   prefers-reduced-motion 时 popMotion/fadeMotion 退化为直接落位（无动画）。
  const reduced = useRespectReducedMotion();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // 退出动画期间节点还在，不能在回到列表后再次 Tab 进去。
    dialog.inert = !open;
    if (open) dialog.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      const dialog = dialogRef.current;
      if (event.key !== 'Tab' || !dialog) return;
      // 正常 Tab 次序交给浏览器，只处理首尾循环和焦点暂时离开弹窗的情况。
      const targets = dialog.querySelectorAll<HTMLElement>('button:enabled, textarea:enabled, [tabindex="0"]');
      const first = targets[0] ?? dialog;
      const last = targets[targets.length - 1] ?? dialog;
      const active = document.activeElement;
      if (active === dialog || !dialog.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // 同一条也可能重新打开。新内容不能沿用上次的编辑暂存或破图状态。
  useLayoutEffect(() => {
    setEditing(false);
    setDraft('');
    setFailedUrl(null);
  }, [open, loading, kind, text, imageUrl, partial]);

  const imageSrc = localImageUrl(imageUrl);
  const state = viewerContentState({
    kind: kind ?? (imageUrl !== undefined ? 'image' : 'text'),
    loading, imageUrl: imageSrc, failedUrl, partial,
  });
  const dialogTitle = state === 'partial' ? '仅预览' : title || (state === 'image' || state === 'unavailable' ? '图片' : '全文');
  // v1.2 C2：浮层现在也有搜索态了。取词与卡片完全同源——App 直接传 store 的 q 原文，
  // 不做二次加工：AND/OR/re: 这类带语法符号的查询同样把整串当 needle（highlightSegments
  // 只去首尾空白、不拆词），字面匹配不到就整体不高亮，与 ClipCard 的表现一字不差。
  const body = state === 'full' || state === 'partial' ? text ?? '' : '';
  const syntax = useMemo(
    () => language || guessLanguage(body.slice(0, HIGHLIGHT_MAX_CHARS)),
    [language, body],
  );
  // 编辑开关只对文本模式有意义；App 没接任何编辑动作时不出这个按钮（props 可选，别处用法不受影响）。
  const editable = state === 'full' && (onPasteText !== undefined || onSaveAsSnippet !== undefined);
  // 编辑与复制始终使用未切分的原文，不能把行号、高亮 HTML 或截断标记灌进 textarea。
  const enterEdit = () => {
    setDraft(body);
    setEditing(true);
  };

  /*
   * ★ AnimatePresence 包住条件根节点：open 翻 false 时旧元素被冻结重放（退出期间
   *   内容仍是关闭前那一帧，不会闪空壳），exit 动画播完才真正卸载。
   * ★ 退出态不响应键盘：上面的 keydown effect 以 open 为闸，open=false 即刻摘掉
   *   自己的 Esc 监听——退出动画期间按 Esc 不会再触发 onClose；全局键盘表此刻
   *   已把 overlayOpen 读成 false，第二次 Esc 的语义回到「隐藏面板」（与改动前
   *   关闭后的第二次 Esc 完全一致），关闭时序不变。
   */
  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="viewer-scrim"
          className="cc-no-drag fixed inset-0 z-[70] flex items-center justify-center bg-scrim p-base backdrop-blur-md sm:p-comfortable"
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
          {...fadeMotion(reduced)}
        >
          {/* 面板用 framer 弹出（POP_IN），不再挂 .cc-pop——两套进场动画会互相打架。 */}
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={dialogTitle}
            tabIndex={-1}
            className="flex max-h-[86vh] w-full max-w-[720px] flex-col overflow-hidden rounded-[18px] border border-line bg-surface shadow-panel focus-visible:outline-offset-[-3px]"
            style={{ boxShadow: 'var(--cc-edge, inset 0 0 0 transparent), var(--cc-shadow)' }}
            {...popMotion(reduced)}
          >
            <header className="flex shrink-0 items-center justify-between gap-snug border-b border-line px-base py-[10px]">
              <h2 className="truncate text-[14px] font-semibold text-ink">{dialogTitle}</h2>
              <button
                type="button"
                title="关闭（Esc）"
                aria-label="关闭预览"
                onClick={onClose}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2 hover:text-ink motion-safe:transition-colors"
              >
                <X size={16} aria-hidden />
              </button>
            </header>

            {state === 'partial' ? (
              <p role="status" className="shrink-0 bg-accent-soft px-base py-tight text-[12px] font-medium text-danger">
                未能读取全文，以下仅显示摘要。
              </p>
            ) : null}
            <div
              className={cn(
                'cc-scroll min-h-0 flex-auto overflow-auto p-base',
                editable && editing && 'flex flex-col',
              )}
            >
              {state === 'loading' ? (
                <p role="status" className="py-comfortable text-center text-[12px] text-ink-2">正在读取…</p>
              ) : state === 'unavailable' ? (
                <div role="status" className="flex flex-col items-center gap-tight py-loose text-[13px] text-ink-2">
                  <ImageOff size={24} aria-hidden />
                  原图不可用
                </div>
              ) : state === 'image' ? (
                <img
                  key={imageSrc}
                  src={imageSrc}
                  alt={dialogTitle}
                  onError={() => setFailedUrl(imageSrc ?? null)}
                  className="mx-auto max-h-[68vh] max-w-full rounded-button object-contain"
                />
              ) : editable && editing ? (
                <textarea
                  autoFocus
                  aria-label="编辑文本"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  spellCheck={false}
                  className="cc-scroll h-[50vh] min-h-[120px] w-full resize-none break-words rounded-input border border-line bg-surface px-snug py-tight font-mono text-[13px] leading-[1.7] text-ink focus:border-primary"
                />
              ) : syntax ? (
                <CodePreview text={body} language={syntax} term={term} />
              ) : (
                <pre
                  tabIndex={0}
                  className="cc-scroll max-h-[60vh] select-text overflow-auto whitespace-pre-wrap px-micro font-sans text-[15px] leading-[1.8] text-ink [overflow-wrap:anywhere]"
                >
                  <PreviewText text={body} term={term} />
                </pre>
              )}
            </div>

            {state === 'full' && (onCopy || editable) ? (
              <footer className="flex shrink-0 flex-wrap items-center justify-end gap-tight border-t border-line px-base py-snug">
                {editable && editing ? (
                  <>
                    {onSaveAsSnippet ? (
                      <button
                        type="button"
                        disabled={!editTextActions(draft).canPaste}
                        onClick={() => onSaveAsSnippet(draft)}
                        className={ACTION_CLASS}
                      >
                        存为片段
                      </button>
                    ) : null}
                    {onCopy ? (
                      <button type="button" onClick={() => onCopy(draft)} className={ACTION_CLASS}>
                        复制
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        dialogRef.current?.focus({ preventScroll: true });
                      }}
                      className={ACTION_CLASS}
                    >
                      取消编辑
                    </button>
                    {onPasteText ? (
                      <button
                        type="button"
                        disabled={!editTextActions(draft).canPaste}
                        onClick={() => onPasteText(draft)}
                        className="min-h-[34px] rounded-button bg-primary px-snug py-micro text-[12px] font-medium text-on-primary hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 motion-safe:transition-opacity"
                      >
                        粘贴修改后内容
                      </button>
                    ) : null}
                  </>
                ) : (
                  <>
                    {onCopy ? (
                      <button type="button" onClick={() => onCopy(body)} className={ACTION_CLASS}>
                        复制全文
                      </button>
                    ) : null}
                    {editable ? (
                      <button type="button" onClick={enterEdit} className={ACTION_CLASS}>
                        编辑
                      </button>
                    ) : null}
                  </>
                )}
              </footer>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
