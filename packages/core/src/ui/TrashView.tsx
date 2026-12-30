import { useEffect, useRef, useState } from 'react';
import { ImageIcon, RotateCcw, Trash2 } from 'lucide-react';
import type { ClipItemDTO } from '../types';
import { TypeBadge } from './TypeBadge';
import { LOAD_MORE_THRESHOLD_PX } from './ListPanel';
import {
  EMPTY_TRASH_CONFIRM_TTL_MS,
  deletedAtText,
  EMPTY_TRASH_HINT,
  emptyTrashLabel,
  isTrashEmpty,
  purgeLabel,
  shouldShowEmptyTrash,
  trashTitle,
} from './trashViewLogic';
import { cn } from './util';

/**
 * 回收站视图（v0.3.0）。
 *
 * 刻意**不复用 ListPanel**：那边绑定了 kind 筛选、搜索高亮、双击粘贴、收藏与
 * 右键菜单一整套活跃列表语义，而回收站里这些全都不成立（删掉的记录不能粘贴，
 * 也没有分类页）。这里只保留三件事：类型徽章、预览、删除时间，加两个动作按钮。
 *
 * 所有平台调用都由 App 注入（与 SettingsView / OptimizeView 一致），组件不碰 getPlatform。
 */
export interface TrashViewProps {
  items: ClipItemDTO[];
  total: number;
  loading: boolean;
  onLoadMore: () => void;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
  onEmptyTrash: () => void;
}

const CARD_CLASS =
  'rounded-[16px] border border-line bg-surface p-base shadow-card';

function dangerButton(pending: boolean) {
  return cn(
    'inline-flex min-h-8 shrink-0 items-center justify-center gap-micro rounded-full px-[10px] text-[12px] font-medium',
    pending ? 'bg-accent text-on-accent' : 'bg-accent-soft text-danger hover:bg-accent hover:text-on-accent',
  );
}

/** 单条回收站卡片。 */
function TrashCard({
  item,
  pending,
  onRestore,
  onPurge,
}: {
  item: ClipItemDTO;
  pending: boolean;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
}) {
  return (
    <div className={cn(CARD_CLASS, 'flex flex-wrap items-start gap-snug', pending && 'border-danger')}>
      <div className="flex min-w-0 flex-[1_1_230px] items-start gap-snug">
        {item.kind === 'image' ? (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-button bg-surface-2 text-ink-3">
            {item.thumbUrl ? (
              <img src={item.thumbUrl} alt="" className="h-16 w-16 object-cover" />
            ) : (
              <ImageIcon size={20} aria-hidden />
            )}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-tight gap-y-micro text-[12px] tabular-nums text-ink-3">
            <TypeBadge kind={item.kind} />
            <span>{deletedAtText(item)}</span>
            {item.sizeLabel ? <span className="truncate">· {item.sizeLabel}</span> : null}
            {item.sourceApp ? <span className="truncate">· {item.sourceApp}</span> : null}
          </div>
          <p
            className={cn(
              'mt-tight line-clamp-2 select-text text-[14px] leading-[1.65] text-ink [overflow-wrap:anywhere]',
              item.kind === 'code' && 'font-mono text-[13px]',
            )}
          >
            {item.preview}
          </p>
          {pending ? <p role="alert" className="mt-micro text-[12px] text-danger">永久删除后无法恢复</p> : null}
        </div>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-[6px]">
        <button
          type="button"
          title="恢复到列表"
          onClick={() => onRestore(item.id)}
          className="inline-flex min-h-8 items-center gap-micro rounded-full bg-primary-soft px-[10px] text-[12px] font-medium text-primary hover:bg-primary hover:text-on-primary"
        >
          <RotateCcw size={14} aria-hidden />
          恢复
        </button>
        <button
          type="button"
          title={pending ? '再次点击将永久删除，无法恢复' : '永久删除（连图片文件一起删）'}
          onClick={() => onPurge(item.id)}
          className={dangerButton(pending)}
        >
          <Trash2 size={14} aria-hidden />
          {purgeLabel(pending)}
        </button>
      </div>
    </div>
  );
}

export function TrashView({
  items,
  total,
  loading,
  onLoadMore,
  onRestore,
  onPurge,
  onEmptyTrash,
}: TrashViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** 清空和单条删除不能同时处于待确认状态。 */
  const [pendingEmpty, setPendingEmpty] = useState(false);
  const [pendingPurge, setPendingPurge] = useState<string | null>(null);

  // 二次确认 3 秒后自动复位：与 Ctrl+Delete / 设置页两个清空按钮同一节奏，
  // 不一致的话用户会以为其中一处坏了。
  useEffect(() => {
    if (!pendingEmpty) return;
    const timer = setTimeout(() => setPendingEmpty(false), EMPTY_TRASH_CONFIRM_TTL_MS);
    return () => clearTimeout(timer);
  }, [pendingEmpty]);

  useEffect(() => {
    if (!pendingPurge) return;
    const timer = setTimeout(() => setPendingPurge(null), EMPTY_TRASH_CONFIRM_TTL_MS);
    return () => clearTimeout(timer);
  }, [pendingPurge]);

  // 列表变短（恢复 / 删掉一条）后滚动位置可能落在空白区，拉回顶部最省事。
  useEffect(() => {
    if (items.length === 0) scrollRef.current?.scrollTo({ top: 0 });
  }, [items.length]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-tight px-base py-snug min-[860px]:px-comfortable">
        <h2 className="text-[22px] font-semibold tabular-nums text-ink">{trashTitle(total)}</h2>
        {pendingEmpty ? <span role="alert" className="text-[12px] text-danger">清空后全部记录将永久删除</span> : null}
        {shouldShowEmptyTrash(total) ? (
          <button
            type="button"
            title="清空回收站后无法恢复"
            onClick={() => {
              setPendingPurge(null);
              if (pendingEmpty) {
                setPendingEmpty(false);
                onEmptyTrash();
              } else {
                setPendingEmpty(true);
              }
            }}
            className={cn(dangerButton(pendingEmpty), 'ml-auto')}
          >
            <Trash2 size={14} aria-hidden />
            {emptyTrashLabel(pendingEmpty)}
          </button>
        ) : null}
      </div>

      <div
        ref={scrollRef}
        className="cc-scroll min-h-0 flex-1 overflow-y-auto px-base pb-base pt-micro min-[860px]:px-comfortable"
        onScroll={(event) => {
          const el = event.currentTarget;
          const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          if (distanceToBottom < LOAD_MORE_THRESHOLD_PX) onLoadMore();
        }}
      >
        {isTrashEmpty(items.length, loading) ? (
          <div className={cn(CARD_CLASS, 'flex flex-col items-center gap-tight text-center')}>
            <Trash2 size={20} aria-hidden className="text-ink-3" />
            <h3 className="text-[14px] font-semibold text-ink">回收站是空的</h3>
            <p className="text-[13px] leading-[1.7] text-ink-2">{EMPTY_TRASH_HINT}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-snug">
            {items.map((item) => (
              <TrashCard
                key={item.id}
                item={item}
                pending={pendingPurge === item.id}
                onRestore={(id) => {
                  setPendingEmpty(false);
                  setPendingPurge(null);
                  onRestore(id);
                }}
                onPurge={(id) => {
                  setPendingEmpty(false);
                  if (pendingPurge === id) {
                    setPendingPurge(null);
                    onPurge(id);
                  } else {
                    setPendingPurge(id);
                  }
                }}
              />
            ))}
            {loading ? (
              <p role="status" className="py-snug text-center text-[12px] text-ink-3">正在加载更多…</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
