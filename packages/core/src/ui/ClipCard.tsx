import type { CSSProperties } from 'react';
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ImageIcon, Sparkles, Star } from 'lucide-react';
import type { ClipItemDTO } from '../types';
import { useClipStore } from '../state/store';
import { TypeBadge } from './TypeBadge';
import { guessLanguage, highlightToHtml, shouldHighlight } from './codeHighlight';
import { highlightSegments } from './highlight';
import { sourceLabel } from './sourceGroups';
import { dayKeyOf, formatCardAge, subscribeCardClock } from './timeline';
import { cn, formatClock } from './util';
import { localImageUrl } from './viewer';

/** 搜索命中片段：用 accent-soft 底衬，暗色主题下同一个变量会自己变深。 */
const HIT_CLASS = 'rounded-sm bg-accent-soft px-0.5 font-semibold text-ink';
const ACTION_CLASS =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-primary-soft hover:text-primary motion-safe:transition-colors';

function Thumbnail({ item, masonry }: { item: ClipItemDTO; masonry: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = localImageUrl(item.thumbUrl);
  const ratio = item.width && item.height ? item.width + ' / ' + item.height : '16 / 9';
  return (
    <div
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-[10px] border border-line bg-surface-2 text-ink-3',
        // 矮窗口跳选时让整张卡片避开渐隐。列表滚动留白 8+20，卡片上下边距与头部 22+28+8。
        masonry
          ? 'max-h-[min(260px,calc(100cqh-86px))] min-h-[90px] w-full [grid-area:preview]'
          : 'h-16 w-16 [grid-area:thumb]',
      )}
      style={masonry ? { aspectRatio: ratio } : undefined}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={masonry ? item.preview : ''}
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <ImageIcon size={20} aria-hidden />
      )}
    </div>
  );
}

/** 订阅的是显示文本，日期没变的旧记录不用重绘，分钟更新也不会重跑父卡片的语法高亮。 */
function CardAge({ ts }: { ts: number }) {
  const readAge = () => formatCardAge(ts);
  const age = useSyncExternalStore(subscribeCardClock, readAge, readAge);
  const date = new Date(ts);
  if (!Number.isFinite(ts) || !Number.isFinite(date.getTime())) return <span className="shrink-0">{age}</span>;
  const exact = dayKeyOf(ts) + ' ' + formatClock(ts);
  return (
    <time className="shrink-0" dateTime={date.toISOString()} title={exact} aria-label={age + '，' + exact}>
      {age}
    </time>
  );
}

/**
 * 列表卡片（spec §6.3 / §6.5）。
 * 交互铁律：**单击 = 选中，双击 = 粘贴**（单击即粘贴误触率太高）。
 * Ctrl / Shift + 单击 = 多选（供 Ctrl+M 拼接）。
 *
 * 长列表裁剪用 CSS content-visibility，不引虚拟滚动库（spec §8.1）。
 */
export interface ClipCardProps {
  item: ClipItemDTO;
  selected: boolean;
  /** 当前搜索词：命中的片段加底衬，空串表示不高亮。 */
  term?: string;
  /** 按来源分组时已由组头标注，卡片不重复显示。 */
  showSource?: boolean;
  /** 瀑布流把正文放在信息行下方，给窄列的图片和代码留出整行。 */
  masonry?: boolean;
  onSelect: (id: string, opts?: { multi?: boolean }) => void;
  onPaste: (id: string) => void;
  onTogglePin: (id: string) => void;
  onHover?: (id: string | null) => void;
  /** 打开优化面板并带出全文；未传则不渲染「优化」按钮。 */
  onOptimize?: (id: string) => void;
  /** 右键菜单入口：回调里带出屏幕坐标，菜单由上层定位。 */
  onContextMenu?: (id: string, x: number, y: number) => void;
  /** 拖出到外部应用（v0.6.0）：传入才让卡片可拖，不传则与旧版一致。 */
  onDragStart?: (id: string) => void;
}

export function ClipCard({
  item,
  selected,
  term = '',
  showSource = true,
  masonry = false,
  onSelect,
  onPaste,
  onTogglePin,
  onHover,
  onOptimize,
  onContextMenu,
  onDragStart,
}: ClipCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) cardRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const isCode = item.kind === 'code';
  const stacked = masonry || isCode;
  const source = showSource ? sourceLabel(item.sourceApp, item.source) : null;
  // ★ 只有图片与文件记录真的能拖出去（Electron 的 startDrag 只认文件路径）。
  //   文本类也挂 draggable 只会让用户拖半天等一句"拖不出去"，所以干脆不给拖拽手柄。
  const canDrag = onDragStart !== undefined && (item.kind === 'image' || item.kind === 'files');
  // P3 动效层 b 项：粘贴成功行闪动。动机：粘贴回传成功后这条会因 touch 跳到列表顶部，
  //   一次 400ms 背景脉冲（.cc-flash，tokens.css）把「刚贴的就是这条」指给用户看——
  //   操作反馈，不是装饰。★ 长列表红线：这里只多一个布尔订阅 + 一个 CSS 类，
  //   不加 motion 节点（闪动的启停由下面这个 effect 本地管，store 只发事件不清零）。
  //   选择器收窄成「闪的、且只闪这一行」的序号：flashId 不是本行时恒为 0，
  //   别的行闪动 / store 任意变化不会让这张卡重渲染。
  const flashEvent = useClipStore((s) => (s.flashId === item.id ? s.flashSeq : 0));
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (flashEvent === 0) {
      setFlashing(false);
      return;
    }
    setFlashing(true);
    // 动画 400ms，多留 50ms 再摘类，避免边缘帧上背景被硬切回。
    const timer = setTimeout(() => setFlashing(false), 450);
    return () => clearTimeout(timer);
  }, [flashEvent]);
  // ★ 铁律二：有搜索词时只做搜索词高亮（shouldHighlight 已把 term 非空判掉），
  //   语法高亮为 null 就原样走 segments 分支。
  const hlHtml = shouldHighlight(item.kind, item.preview, term)
    ? highlightToHtml(item.preview, guessLanguage(item.preview) ?? 'javascript')
    : null;
  return (
    <div
      ref={cardRef}
      data-cc-item-id={item.id}
      onClick={(event) => {
        const multi = event.ctrlKey || event.metaKey || event.shiftKey;
        onSelect(item.id, multi ? { multi: true } : undefined);
      }}
      onDoubleClick={() => onPaste(item.id)}
      // ★ 拖出到外部（P1-5）：HTML5 拖拽在这里必须被**阻止**。
      //   浏览器默认的 dataTransfer 拖拽出不了窗口；真正把内容交给资源管理器 / 其它
      //   应用的是主进程的 webContents.startDrag，所以这里只把 id 报上去，
      //   preventDefault 掉默认行为（否则 Electron 会先跑一遍空的 HTML5 拖拽）。
      draggable={canDrag}
      onDragStart={(event) => {
        event.preventDefault();
        if (canDrag) onDragStart(item.id);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu?.(item.id, event.clientX, event.clientY);
      }}
      onMouseEnter={() => onHover?.(item.id)}
      onMouseLeave={() => onHover?.(null)}
      title={canDrag ? '单击选中 · 双击粘贴 · 可拖到其它程序' : '单击选中 · 双击粘贴'}
      className={cn(
        // shadow-card 已含 --cc-edge 高光。始终保留 1px 边框，只过渡颜色，选中和悬停不挪动内容。
        'cc-card relative min-w-0 cursor-default rounded-[16px] border bg-surface px-snug py-[10px] shadow-card motion-safe:transition-colors',
        // 闪动走 CSS 类：prefers-reduced-motion 下 tokens.css 的 media query 让它整体不生效。
        flashing ? 'cc-flash' : '',
        selected ? 'border-primary' : 'border-line hover:border-line-strong',
      )}
      style={{
        borderColor: selected ? 'color-mix(in srgb, var(--cc-primary) 80%, var(--cc-surface))' : undefined,
        backgroundColor: selected ? 'color-mix(in srgb, var(--cc-primary-soft) 46%, var(--cc-surface))' : undefined,
        contentVisibility: 'auto',
        containIntrinsicSize: item.kind === 'image'
          ? masonry ? 'auto 206px' : 'auto 64px'
          : stacked ? 'auto 90px' : 'auto 48px',
      } as CSSProperties}
    >
      <div
        className={cn(
          'cc-card-grid grid gap-x-tight',
          stacked ? 'items-center gap-y-tight' : 'gap-y-micro',
          masonry && 'cc-card-grid--masonry',
          !masonry && isCode && 'cc-card-grid--code',
          !masonry && item.kind === 'image' && 'cc-card-grid--image',
        )}
      >
        <TypeBadge kind={item.kind} className="justify-self-start [grid-area:badge]" />
        {item.kind === 'image' ? <Thumbnail key={item.thumbUrl} item={item} masonry={masonry} /> : null}

        {masonry && item.kind === 'image' ? null : (
          <div
            className={cn(
              'cc-card-preview min-w-0 text-ink [grid-area:preview]',
              // 20px 首行与 28px 徽章、操作按钮的中心对齐。
              !stacked && 'pt-micro',
              isCode && 'rounded-[10px] border border-line bg-surface-2 px-snug py-[6px] font-mono text-[13px] [font-variant-ligatures:none]',
            )}
            style={isCode ? { backgroundColor: 'var(--cc-code-bg, var(--cc-surface-2))' } : undefined}
          >
            <p className={cn(
              'min-h-[20px] [overflow-wrap:anywhere]',
              !isCode && 'text-[14px]',
              'leading-[20px]',
              masonry ? 'line-clamp-6' : 'line-clamp-2',
            )}>
              {hlHtml !== null ? (
                <span className="cc-hljs" dangerouslySetInnerHTML={{ __html: hlHtml }} />
              ) : (
                highlightSegments(item.preview, term).map((segment, index) =>
                  segment.hit ? (
                    <mark key={index} className={HIT_CLASS}>{segment.text}</mark>
                  ) : (
                    <Fragment key={index}>{segment.text}</Fragment>
                  ),
                )
              )}
            </p>
          </div>
        )}
        <div className="flex min-w-0 items-center gap-micro overflow-hidden whitespace-nowrap text-[12px] leading-[16px] tabular-nums text-ink-3 [grid-area:meta]">
          {/* 时间始终完整，优先保留来源，尺寸和域名只取剩余宽度。 */}
          <span className="flex max-w-full shrink-0 items-center gap-micro">
            {source ? (
              <>
                <span className="truncate" title={source}>
                  {source}
                </span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <CardAge ts={item.createdAt} />
          </span>
          {item.sizeLabel ? (
            <span className="truncate" title={item.sizeLabel}>
              · {item.sizeLabel}
            </span>
          ) : null}
          {item.urlPreview ? (
            <span className="truncate" title={item.urlPreview.title || item.urlPreview.url}>
              · {item.urlPreview.domain}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-micro [grid-area:actions]">
          {onOptimize ? (
            <button
              type="button"
              title="优化提示词"
              aria-label="优化提示词"
              onClick={(event) => {
                // 同收藏按钮：单击只开优化面板，不能顺带选中卡片。
                event.stopPropagation();
                onOptimize(item.id);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              className={ACTION_CLASS}
            >
              <Sparkles size={15} aria-hidden />
            </button>
          ) : null}

          <button
            type="button"
            title={item.pinned ? '取消收藏' : '收藏（Ctrl+D）'}
            aria-label="收藏"
            aria-pressed={item.pinned}
            onClick={(event) => {
              // 固定按钮：单击不能冒泡成"选中卡片"。
              event.stopPropagation();
              onTogglePin(item.id);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            className={cn(ACTION_CLASS, item.pinned && 'bg-primary-soft text-primary')}
          >
            <Star size={15} fill={item.pinned ? 'currentColor' : 'none'} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
