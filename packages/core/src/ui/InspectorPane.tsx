import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  BookmarkPlus, Braces, CalendarClock, ChevronUp, ClipboardPaste, ClipboardType, Copy,
  FileText, ImageOff, Layers, Link2, PanelRightClose, Pencil, Pin, QrCode, ScanText,
  Sparkles, SquareArrowOutUpRight, WandSparkles, X, type LucideIcon,
} from 'lucide-react';
import type { ClipItemDTO } from '../types';
import {
  canUseTransform,
  inspectorContent,
  inspectorHighlight,
  inspectorImageSource,
  inspectorJsonLabel,
  inspectorKey,
  inspectorMetrics,
  inspectorSource,
  inspectorSwatch,
  inspectorTime,
  inspectorTimestampLabel,
  inspectorUrl,
  type InspectorSmartMeta,
  type InspectorTransformPreview,
} from './inspectorLogic';
import { editTextActions } from './textEdit';
import { TypeBadge } from './TypeBadge';
import { cn } from './util';

export type { InspectorSmartMeta, InspectorTransformPreview } from './inspectorLogic';

export interface InspectorPaneProps {
  item: ClipItemDTO | null;
  fullText: string;
  imageUrl?: string;
  loading?: boolean;
  smartMeta?: InspectorSmartMeta;
  quickTransforms?: readonly { id: string; label: string; category?: string }[];
  transformPreview?: InspectorTransformPreview | null;
  onClose: () => void;
  onPaste: () => void;
  onPastePlain?: () => void;
  onCopy?: (text: string) => void;
  onTogglePin?: () => void;
  onPinToScreen?: () => void;
  onSaveAsSnippet?: (text: string) => void;
  onEnqueueStack?: () => void;
  onOpenOcr?: () => void;
  onOpenQr?: () => void;
  onOpenOptimize?: () => void;
  onOpenAssist?: () => void;
  onApplyTransform?: (id: string) => void;
  onPasteTransformed?: (output: string) => void;
  onSaveTransformed?: (output: string) => void;
  onClearTransformPreview?: () => void;
  onPasteEdited?: (text: string) => void;
}

const tool = 'cc-control bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink';
const card = 'flex min-w-0 flex-col gap-[4px] rounded-card border border-line bg-surface-2 p-tight';
const pre = 'cc-scroll m-0 max-h-[160px] select-text overflow-auto whitespace-pre-wrap break-words font-mono leading-relaxed';

function IconButton({ icon: Icon, label, onClick, pressed }: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  pressed?: boolean;
}) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      className={cn(tool, 'shrink-0 px-[4px]', pressed && 'bg-primary-soft text-ink')}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
    >
      <Icon size={15} aria-hidden />
    </button>
  );
}

function ValueRow({ label, value, copy }: { label: string; value: string; copy?: (value: string) => void }) {
  const content = (
    <>
      <span className="max-w-[40%] shrink-0 truncate text-ink-2" title={label}>{label}</span>
      <span className="min-w-0 flex-1 select-text whitespace-normal break-all text-left font-mono">{value || '（空）'}</span>
    </>
  );
  if (!copy || !value) return <div className="flex items-center gap-tight">{content}</div>;
  return (
    <button type="button" className="cc-control w-full shrink-0 gap-tight bg-surface py-[4px] text-ink" title={'复制 ' + label} onClick={() => copy(value)}>
      {content}
      <Copy size={12} aria-hidden className="shrink-0 text-ink-2" />
    </button>
  );
}

function SmartCards({ meta, copy }: { meta: InspectorSmartMeta; copy?: (text: string) => void }) {
  const { color, json, timestamp, url, base64 } = meta;
  const swatch = color && inspectorSwatch(color);
  const link = url && inspectorUrl(url);
  return (
    <>
      {color && swatch && (
        <section className={card} aria-label="颜色">
          <div className="cc-swatch overflow-hidden rounded-button border border-line">
            <div className="h-[64px]" style={{ backgroundColor: swatch }} />
          </div>
          <ValueRow label="HEX" value={color.hex} copy={copy} />
          <ValueRow label="RGB" value={color.rgbLabel} copy={copy} />
          <ValueRow label="HSL" value={color.hslLabel} copy={copy} />
        </section>
      )}
      {json && (
        <div className="flex items-center gap-tight rounded-card bg-surface-2 p-tight">
          <Braces size={15} aria-hidden /><strong>JSON</strong>{inspectorJsonLabel(json)}
        </div>
      )}
      {timestamp && (
        <section className={card} aria-label="时间戳">
          <strong className="flex items-center gap-[4px]">
            <CalendarClock size={14} aria-hidden />{inspectorTimestampLabel(timestamp.unit)}
          </strong>
          <ValueRow label="本地" value={timestamp.local} copy={copy} />
          <ValueRow label="ISO" value={timestamp.iso} copy={copy} />
          <ValueRow label="毫秒" value={String(timestamp.ms)} copy={copy} />
        </section>
      )}
      {link && (
        <section className={card} aria-label="网址解析">
          <strong className="flex items-center gap-[4px]"><Link2 size={14} aria-hidden />网址 · {link.params.length} 个参数</strong>
          <span className="select-text break-all font-mono">{link.address}</span>
          {link.params.length > 0 && (
            <div className="cc-scroll flex max-h-[160px] flex-col gap-[4px] overflow-y-auto">
              {link.params.map(({ key, value }, i) => (
                <ValueRow key={i} label={key || '无名称'} value={value} copy={copy} />
              ))}
            </div>
          )}
        </section>
      )}
      {base64 && (
        <section className={card} aria-label="Base64 解码预览">
          <strong>Base64 解码预览</strong>
          <pre className={pre}>{base64.decoded}</pre>
        </section>
      )}
    </>
  );
}

function ImagePreview({ item, imageUrl, onOpenOcr, onOpenQr, onPinToScreen }: DetailProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = inspectorImageSource(imageUrl, item.thumbUrl, failed);
  return (
    <>
      {url ? (
        <img
          className="max-h-[48vh] w-full rounded-card bg-surface-2 object-contain"
          src={url}
          alt="剪贴板图片"
          onError={() => setFailed((urls) => [...urls, url])}
        />
      ) : (
        <div className="flex items-center justify-center gap-tight p-snug text-ink-2" role="status">
          <ImageOff size={16} aria-hidden />图片预览不可用
        </div>
      )}
      <div className="flex flex-wrap gap-[4px]">
        {onOpenOcr && <button type="button" className={tool} onClick={onOpenOcr}><ScanText size={14} aria-hidden />OCR 识别</button>}
        {onOpenQr && <button type="button" className={tool} onClick={onOpenQr}><QrCode size={14} aria-hidden />识别二维码</button>}
        {onPinToScreen && <button type="button" className={tool} onClick={onPinToScreen}><SquareArrowOutUpRight size={14} aria-hidden />贴图置顶</button>}
      </div>
    </>
  );
}

function TransformArea({
  quickTransforms, transformPreview: preview, onApplyTransform, onPasteTransformed,
  onCopy, onSaveTransformed, onClearTransformPreview,
}: InspectorPaneProps) {
  const result = useRef<HTMLElement>(null);
  useEffect(() => {
    if (preview) result.current?.scrollIntoView({ block: 'nearest' });
  }, [preview?.id, preview?.output, preview?.error]);

  return (
    <>
      {quickTransforms?.length && onApplyTransform ? (
        <section aria-label="快捷转换" className="flex flex-wrap items-center gap-[4px]">
          <span className="inline-flex items-center gap-[4px] text-ink-2">
            <WandSparkles size={14} aria-hidden />本地转换
          </span>
          {quickTransforms.map(({ id, label, category }) => (
            <button
              key={id}
              type="button"
              title={category ? category + ' · ' + label : label}
              aria-pressed={preview?.id === id}
              className={cn('cc-control rounded-full text-ink', preview?.id === id ? 'bg-primary-soft' : 'bg-surface-2')}
              onClick={() => onApplyTransform(id)}
            >
              {label}
            </button>
          ))}
        </section>
      ) : null}
      {preview && (
        <section ref={result} className={card} aria-label="转换结果" aria-live="polite">
          <div className="flex items-center justify-between gap-tight">
            <strong className="truncate">{preview.label}</strong>
            {onClearTransformPreview && (
              <button type="button" className={tool} onClick={onClearTransformPreview}>
                <ChevronUp size={14} aria-hidden />收起
              </button>
            )}
          </div>
          {canUseTransform(preview) ? (
            <>
              <pre className={pre}>{preview.output}</pre>
              <div className="flex flex-wrap gap-[4px]">
                {onPasteTransformed && (
                  <button type="button" className="cc-control bg-primary text-on-primary" onClick={() => onPasteTransformed(preview.output)}>
                    直接贴回
                  </button>
                )}
                {onCopy && <button type="button" className={tool} onClick={() => onCopy(preview.output)}>复制</button>}
                {onSaveTransformed && (
                  <button type="button" className={tool} onClick={() => onSaveTransformed(preview.output)}>存为新记录</button>
                )}
              </div>
            </>
          ) : (
            <span className="break-words text-danger-ink" role="status">
              {preview.ok ? '转换结果为空' : preview.error || '转换失败'}
            </span>
          )}
        </section>
      )}
    </>
  );
}

type DetailProps = InspectorPaneProps & { item: ClipItemDTO };

function InspectorDetail(props: DetailProps) {
  const {
    item, fullText, loading = false, smartMeta, onClose, onPaste, onPastePlain, onCopy,
    onTogglePin, onPinToScreen, onSaveAsSnippet, onEnqueueStack, onOpenOptimize, onOpenAssist, onPasteEdited,
  } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const editToggle = useRef<HTMLButtonElement>(null);
  const mode = inspectorContent(item.kind, loading, draft !== null);
  const editing = mode === 'editing';
  const textMode = mode === 'text';
  const source = inspectorSource(item);
  const stats = smartMeta?.stats;
  const metrics = useMemo(
    () => loading ? '读取中…' : inspectorMetrics(item, fullText, stats),
    [item, fullText, stats, loading],
  );
  const json = !!smartMeta?.json;
  const highlighted = useMemo(
    () => textMode ? inspectorHighlight(item.kind, fullText, json) : null,
    [item.kind, fullText, textMode, json],
  );
  const canPaste = !loading && (!editing || editTextActions(draft ?? '').canPaste);

  function paste() {
    if (!canPaste) return;
    if (editing && draft !== null) onPasteEdited?.(draft);
    else onPaste();
  }

  function cancelEdit() {
    setDraft(null);
    editToggle.current?.focus({ preventScroll: true });
  }

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    const target = event.target instanceof HTMLTextAreaElement ? 'editor'
      : event.target instanceof HTMLButtonElement ? 'button' : 'pane';
    const key = inspectorKey(event.nativeEvent, target, draft);
    if (target === 'editor' || editing || event.key === ' ' || event.key === 'Enter') event.stopPropagation();
    if (key === 'none') return;
    event.stopPropagation();
    event.preventDefault();
    if (key === 'close') onClose();
    else if (key === 'cancel') cancelEdit();
    else if (key === 'plain' && textMode) onPastePlain?.();
    else if (key === 'pin' && !loading && mode !== 'files') onPinToScreen?.();
    else if (key === 'paste' || key === 'pasteEdited') paste();
  }

  return (
    <aside
      aria-label="内容检查器"
      aria-busy={loading}
      className="cc-no-drag flex h-full min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface text-[12px] text-ink"
      onKeyDown={handleKey}
    >
      <header className="flex shrink-0 flex-col gap-[4px] border-b border-line px-snug py-tight">
        <div className="flex items-center gap-tight">
          <TypeBadge kind={item.kind} />
          <strong className="min-w-0 flex-1 truncate text-[13px]" title={source}>{source}</strong>
          <IconButton icon={Pin} label={item.pinned ? '取消置顶' : '置顶记录'} onClick={onTogglePin} pressed={item.pinned} />
          <IconButton icon={PanelRightClose} label="关闭预览（Space）" onClick={onClose} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-[4px] text-[11px] text-ink-2">
          <time>{inspectorTime(item.createdAt)}</time>
          <span className="rounded-full bg-surface-2 px-tight py-[2px]" title={!loading && stats ? stats.words + ' 词' : undefined}>
            {metrics}
          </span>
        </div>
      </header>
      <div className="cc-scroll min-h-0 flex-1 overflow-y-auto p-snug" tabIndex={0} aria-label="预览内容">
        <div className="flex min-w-0 flex-col gap-pane">
          {loading ? (
            <div role="status" className="p-snug text-center text-ink-2">正在读取内容…</div>
          ) : mode === 'image' ? (
            <ImagePreview {...props} />
          ) : mode === 'files' ? (
            <pre className={pre}>{item.preview || '暂无文件摘要'}</pre>
          ) : (
            <>
              {textMode && smartMeta && <SmartCards meta={smartMeta} copy={onCopy} />}
              <div className="flex flex-wrap items-center gap-[4px]">
                <strong className="flex-1">{editing ? '临时编辑' : '全文'}</strong>
                {onCopy && <IconButton icon={Copy} label={editing ? '复制草稿' : '复制全文'} onClick={() => onCopy(draft ?? fullText)} />}
                {onPasteEdited && (
                  <button
                    ref={editToggle}
                    type="button"
                    className={tool}
                    aria-pressed={editing}
                    onClick={() => editing ? cancelEdit() : setDraft(fullText)}
                  >
                    <Pencil size={13} aria-hidden />{editing ? '取消编辑' : '临时编辑后直贴'}
                  </button>
                )}
              </div>
              {editing ? (
                <textarea
                  autoFocus
                  rows={10}
                  spellCheck={false}
                  aria-label="临时编辑内容"
                  className="cc-scroll w-full resize-y rounded-input border border-line bg-surface p-tight font-mono leading-relaxed text-ink focus:border-primary"
                  value={draft ?? ''}
                  onChange={(event) => setDraft(event.target.value)}
                />
              ) : (
                <>
                  <pre className={cn(pre, 'max-h-[40vh] text-[13px]', !highlighted && item.kind !== 'code' && 'font-sans')}>
                    {highlighted !== null
                      ? <code className="cc-hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
                      : fullText || '暂无文本'}
                  </pre>
                  <TransformArea {...props} />
                  {onOpenOptimize && (
                    <div className="border-t border-line pt-tight">
                      <button type="button" className={tool} onClick={onOpenOptimize}>
                        <Sparkles size={14} aria-hidden />AI 优化
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-[4px] border-t border-line px-tight py-tight">
        <button
          type="button"
          className="cc-control bg-primary font-semibold text-on-primary"
          disabled={!canPaste}
          onClick={paste}
        >
          <ClipboardPaste size={14} aria-hidden />
          {editing ? '贴回修改内容' : '贴回原窗口'}
          <kbd className="cc-keycap">{editing ? 'Ctrl+Enter' : 'Enter'}</kbd>
        </button>
        {textMode && <IconButton icon={ClipboardType} label="纯文本（Ctrl+Shift+Enter）" onClick={onPastePlain} />}
        {(textMode || mode === 'image') && <IconButton icon={SquareArrowOutUpRight} label="贴图（Ctrl+T）" onClick={onPinToScreen} />}
        {!editing && !loading && <IconButton icon={Layers} label="入队" onClick={onEnqueueStack} />}
        {(textMode || editing) && onSaveAsSnippet && (
          <IconButton icon={BookmarkPlus} label="存片段" onClick={() => onSaveAsSnippet(draft ?? fullText)} />
        )}
        {textMode && <IconButton icon={Sparkles} label="AI 助手" onClick={onOpenAssist} />}
      </footer>
    </aside>
  );
}

/** 用记录 id 隔离草稿、坏图状态和滚动位置，异步换条时不展示上一条的数据。 */
export function InspectorPane(props: InspectorPaneProps) {
  if (!props.item) {
    return (
      <aside aria-label="内容检查器" className="cc-no-drag flex h-full min-w-0 flex-col rounded-card border border-line bg-surface p-snug text-[12px] text-ink-2">
        <div className="flex justify-end"><IconButton icon={X} label="关闭预览（Space）" onClick={props.onClose} /></div>
        <div className="flex flex-1 flex-col items-center justify-center gap-tight" role="status">
          <FileText size={24} aria-hidden />
          {props.loading ? '正在读取内容…' : '选择一条记录查看详情'}
        </div>
      </aside>
    );
  }
  return <InspectorDetail {...props} key={props.item.id} item={props.item} />;
}
