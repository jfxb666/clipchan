import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ClipboardPaste, Copy, FileText, ImageOff, Link2, Maximize2, PanelsTopLeft, QrCode,
  ScanText, Sparkles, SquarePlus, Star, X,
} from 'lucide-react';
import type { ClipItemDTO } from '../types';
import { CodePreview, PreviewText } from './TextViewer';
import { TypeBadge } from './TypeBadge';
import { HIGHLIGHT_MAX_CHARS, guessLanguage } from './codeHighlight';
import { useRespectReducedMotion } from './motion';
import { sourceLabel } from './sourceGroups';
import { dayKeyOf } from './timeline';
import { cn, formatClock } from './util';
import { inspectorMetaLabel, localImageUrl } from './viewer';

export interface InspectorPaneProps {
  /** App 只传当前结果里的单选项，负责读取本地内容、丢弃旧请求。 */
  item: ClipItemDTO | null;
  text?: string;
  imageUrl?: string;
  loading?: boolean;
  /** 读取失败后回退到摘要。摘要只供阅读，不能当作全文存入片段。 */
  partial?: boolean;
  term?: string;
  language?: string;
  showPaste?: boolean;
  className?: string;
  onClose: () => void;
  onPaste: (id: string) => void;
  onCopy: (id: string) => void;
  onTogglePin: (id: string) => void;
  onOpenViewer: (id: string) => void;
  onOptimize?: (id: string) => void;
  onSaveAsSnippet?: (text: string) => void;
  onOcr?: (id: string) => void;
  onQr?: (id: string) => void;
}

const TOOL_CLASS =
  'inline-flex h-[32px] min-w-[28px] flex-1 items-center justify-center rounded-button text-ink-2 hover:bg-surface-2 hover:text-ink motion-safe:transition-colors';
// Tailwind 3 无法为整色 CSS 变量生成 bg-surface-2/80，用 color-mix 保留主题色和透明度。
const SOFT_ACTION_CLASS =
  'inline-flex items-center justify-center whitespace-nowrap border border-line bg-clip-padding bg-[color-mix(in_srgb,var(--cc-surface-2)_80%,transparent)] text-ink-2 hover:bg-surface-2 hover:text-ink motion-safe:transition-colors';
const PILL_CLASS = cn(SOFT_ACTION_CLASS, 'min-h-8 gap-micro rounded-full px-tight text-[12px] font-medium');

function InspectorSkeleton() {
  return (
    <div role="status" className="space-y-base p-base motion-safe:animate-pulse">
      <span className="sr-only">正在读取预览…</span>
      <div className="h-3 w-2/5 rounded-full bg-surface-2" />
      <div className="h-3 w-full rounded-full bg-surface-2" />
      <div className="h-3 w-4/5 rounded-full bg-surface-2" />
      <div className="h-3 w-3/5 rounded-full bg-surface-2" />
    </div>
  );
}

function ImagePreview({ imageUrl }: { imageUrl?: string }) {
  const [failed, setFailed] = useState(false);
  const src = localImageUrl(imageUrl);
  return (
    <div className="flex min-h-[132px] items-center justify-center overflow-hidden rounded-[14px] border border-line bg-surface-2">
      {src && !failed ? (
        <img
          src={src}
          alt="原图预览"
          onError={() => setFailed(true)}
          className="max-h-[44vh] max-w-full object-contain"
        />
      ) : (
        <div role="status" className="flex flex-col items-center gap-tight text-[13px] text-ink-2">
          <ImageOff size={22} aria-hidden />
          原图不可用
        </div>
      )}
    </div>
  );
}

function linkDomain(url: string): string {
  try {
    return new URL(/^www\./i.test(url) ? 'https://' + url : url).hostname.replace(/^www\./i, '') || '链接';
  } catch {
    return '链接';
  }
}

/** 只读缓存中的文字。没有外部站点图标、可导航链接或联网补全。 */
function LinkPreview({ item, text, term }: { item: ClipItemDTO; text: string; term?: string }) {
  const cached = item.urlPreview;
  const domain = cached?.domain.trim() || linkDomain(text);
  return (
    <article className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-surface shadow-card">
      <div className="bg-primary-soft px-base py-snug">
        <span className="inline-flex max-w-full items-center gap-[6px] rounded-full bg-surface px-tight py-micro text-[12px] font-medium text-primary">
          <Link2 size={14} className="shrink-0" aria-hidden />
          <span className="truncate">{domain}</span>
        </span>
        {cached?.title.trim() ? (
          <h3 className="mt-tight select-text text-[17px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]">
            <PreviewText text={cached.title} term={term} />
          </h3>
        ) : null}
      </div>
      <div className="space-y-tight p-snug">
        <p className="select-text text-[13px] leading-relaxed text-ink [overflow-wrap:anywhere]">
          <PreviewText text={text} term={term} />
        </p>
        <p className="text-[11px] text-ink-3">仅展示本地缓存，不联网</p>
      </div>
    </article>
  );
}

/** 桌面端只提供「文件 首文件名 等 N 个文件」摘要，绝不推测其余文件名或读取路径。 */
function FilesPreview({ item, term }: { item: ClipItemDTO; term?: string }) {
  const names = item.preview
    .replace(/^文件(?:\s+|$)/, '')
    .replace(/\s+等\s+\d+\s+个文件$/, '')
    .split(/\r?\n/)
    .map((name) => name.split(/[\\/]/).pop()?.trim())
    .filter((name): name is string => !!name);
  return (
    <div className="flex items-center gap-base rounded-[14px] border border-line bg-surface-2 p-base">
      <div aria-hidden className="relative ml-micro h-12 w-10 shrink-0">
        <div className="absolute inset-0 -rotate-12 rounded-[7px] border border-line-strong bg-badge-text" />
        <div className="absolute inset-0 flex rotate-[5deg] items-center justify-center rounded-[7px] border border-line bg-surface text-primary shadow-card">
          <FileText size={22} />
        </div>
      </div>
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold tabular-nums text-ink">{inspectorMetaLabel(item)}</h3>
        {names.map((name, index) => (
          <p key={index} className="mt-micro select-text text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
            <PreviewText text={name} term={term} />
          </p>
        ))}
      </div>
    </div>
  );
}

function InspectorMeta({ item, text, codeLanguage }: { item: ClipItemDTO; text?: string; codeLanguage?: string }) {
  const source = sourceLabel(item.sourceApp, item.source);
  const date = new Date(item.createdAt);
  // CodePreview 的语言名除 C# 和 C++ 外，均只调整了大小写。
  const languageTag = codeLanguage === 'csharp' ? 'c#' : codeLanguage === 'cpp' ? 'c++' : codeLanguage?.trim().toLowerCase();
  const tags = [...new Set(item.tags?.filter((tag) => tag.trim() && tag.trim().toLowerCase() !== languageTag))];
  return (
    <div className="mt-base space-y-tight border-t border-line pt-snug text-[12px] leading-[18px] text-ink-3">
      <div className="flex flex-wrap items-center gap-x-tight gap-y-micro tabular-nums">
        <span className="max-w-full truncate font-medium text-ink-2" title={source}>{source}</span>
        {Number.isFinite(date.getTime()) ? (
          <time dateTime={date.toISOString()}>{dayKeyOf(item.createdAt)} {formatClock(item.createdAt)}</time>
        ) : (
          <span>时间未知</span>
        )}
        {item.kind !== 'files' ? <span>{inspectorMetaLabel(item, text)}</span> : null}
      </div>
      {tags.length > 0 ? (
        <ul aria-label="标签" className="flex flex-wrap gap-[6px]">
          {tags.map((tag) => (
            <li key={tag} className="max-w-full truncate rounded-full bg-surface-2 px-tight py-[2px] text-[11px] text-ink-2" title={tag}>
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function InspectorContent({
  item, text, imageUrl, term, language, partial, showPaste = true,
  onPaste, onCopy, onOptimize, onSaveAsSnippet, onTogglePin, onOpenViewer, onOcr, onQr,
}: InspectorPaneProps & { item: ClipItemDTO }) {
  const { id, kind } = item;
  const isText = kind !== 'image' && kind !== 'files';
  const summaryOnly = isText && (partial || !text);
  const body = text || item.urlPreview?.url || item.preview;
  const canUseText = isText && !summaryOnly && body.trim() !== '';
  const codeLanguage = kind === 'code'
    ? language || guessLanguage(body.slice(0, HIGHLIGHT_MAX_CHARS)) || 'javascript'
    : undefined;

  return (
    <>
      <div className="cc-scroll min-h-0 flex-1 overflow-y-auto p-base">
        {summaryOnly ? (
          <p role="status" className="mb-snug rounded-input bg-accent-soft px-snug py-tight text-[12px] font-medium text-danger">
            仅预览 · 未能读取全文，以下为摘要。
          </p>
        ) : null}
        {kind === 'image' ? (
          <ImagePreview key={imageUrl} imageUrl={imageUrl} />
        ) : kind === 'link' ? (
          <LinkPreview item={item} text={body} term={term} />
        ) : kind === 'files' ? (
          <FilesPreview item={item} term={term} />
        ) : kind === 'code' ? (
          <CodePreview text={body} language={codeLanguage} term={term} />
        ) : (
          <p className={cn(
            'select-text whitespace-pre-wrap text-[14px] leading-[1.85] text-ink [overflow-wrap:anywhere]',
            kind === 'path' && 'font-mono text-[13px]',
            kind === 'number' && 'text-[22px] font-semibold tabular-nums',
          )}>
            <PreviewText text={body} term={term} />
          </p>
        )}
        <InspectorMeta item={item} text={isText ? body : undefined} codeLanguage={codeLanguage} />
        {kind === 'image' && (onOcr || onQr) ? (
          <div className="mt-snug flex flex-wrap gap-tight">
            {onOcr ? (
              <button type="button" className={PILL_CLASS} onClick={() => onOcr(id)}>
                <ScanText size={15} aria-hidden />识别文字
              </button>
            ) : null}
            {onQr ? (
              <button type="button" className={PILL_CLASS} onClick={() => onQr(id)}>
                <QrCode size={15} aria-hidden />识别二维码
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <footer className="shrink-0 space-y-tight border-t border-line bg-surface px-snug py-[10px]">
        {!summaryOnly ? (
          <div className="flex items-center gap-tight">
            {showPaste ? (
              <button
                type="button"
                className="inline-flex min-h-9 flex-1 items-center justify-center gap-[6px] rounded-button bg-primary text-[13px] font-semibold text-on-primary hover:opacity-90 motion-safe:transition-opacity"
                onClick={() => onPaste(id)}
              >
                <ClipboardPaste size={15} aria-hidden />贴回
              </button>
            ) : null}
            <button
              type="button"
              className={cn(SOFT_ACTION_CLASS, 'min-h-9 flex-1 gap-[6px] rounded-button text-[13px] font-semibold')}
              onClick={() => onCopy(id)}
            >
              <Copy size={15} aria-hidden />复制
            </button>
          </div>
        ) : null}
        <div className="flex items-center gap-tight">
          {canUseText && onOptimize ? (
            <button
              type="button"
              title="优化提示词"
              aria-label="优化提示词"
              className={TOOL_CLASS}
              onClick={() => onOptimize(id)}
            >
              <Sparkles size={16} aria-hidden />
            </button>
          ) : null}
          {canUseText && onSaveAsSnippet ? (
            <button
              type="button"
              title="存为片段"
              aria-label="存为片段"
              className={TOOL_CLASS}
              onClick={() => onSaveAsSnippet(body)}
            >
              <SquarePlus size={16} aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="收藏"
            aria-pressed={item.pinned}
            title={item.pinned ? '取消收藏' : '收藏（Ctrl+D）'}
            className={cn(TOOL_CLASS, item.pinned && 'text-primary')}
            onClick={() => onTogglePin(id)}
          >
            <Star size={16} fill={item.pinned ? 'currentColor' : 'none'} aria-hidden />
          </button>
          {kind !== 'files' ? (
            <button
              type="button"
              title="Space 放大"
              aria-label="放大"
              className={TOOL_CLASS}
              onClick={() => onOpenViewer(id)}
            >
              <Maximize2 size={16} aria-hidden />
            </button>
          ) : null}
        </div>
      </footer>
    </>
  );
}

/** 非模态侧栏。由 App 控制挂载与宽度，按记录重置阅读位置，不抢列表的键盘焦点。 */
export function InspectorPane(props: InspectorPaneProps) {
  const { item, loading, onClose, className } = props;
  const reduced = useRespectReducedMotion();
  return (
    <motion.aside
      aria-label="记录预览"
      aria-busy={loading || undefined}
      initial={reduced ? false : { opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduced ? undefined : { opacity: 0, x: 12, transition: { duration: 0.15 } }}
      transition={reduced ? { duration: 0 } : { duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'cc-no-drag flex h-full min-h-0 w-full min-w-0 flex-col self-stretch overflow-hidden border-l border-line bg-surface bg-clip-padding backdrop-blur-md',
        className,
      )}
      style={{ backgroundColor: 'color-mix(in srgb, var(--cc-surface) 95%, transparent)' }}
    >
      <header className="flex shrink-0 items-center gap-tight border-b border-line px-base py-[10px]">
        <h2 className="text-[14px] font-semibold text-ink">预览</h2>
        {item && !loading ? <TypeBadge kind={item.kind} /> : null}
        <button
          type="button"
          title="关闭预览（Esc）"
          aria-label="关闭预览"
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink motion-safe:transition-colors"
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </header>
      {loading ? (
        <InspectorSkeleton />
      ) : item ? (
        <InspectorContent key={item.id} {...props} item={item} />
      ) : (
        <div role="status" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-snug p-base text-center text-[13px] text-ink-3">
          <PanelsTopLeft size={28} strokeWidth={1.5} aria-hidden />
          选中一条记录，在这里预览
        </div>
      )}
    </motion.aside>
  );
}
