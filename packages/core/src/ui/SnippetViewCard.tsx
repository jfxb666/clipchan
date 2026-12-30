import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ClipboardPaste, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Snippet, SnippetInput } from '../types';
import { cn } from './util';
import {
  SNIPPET_CONFIRM_TTL_MS,
  SNIPPET_CONTENT_MAX,
  SNIPPET_TITLE_MAX,
  emptySnippetHint,
  snippetLabel,
  snippetMeta,
  snippetPreview,
  sortSnippets,
  validateSnippet,
} from './snippetView';

/**
 * 片段库（v0.6.0 / P1-6）。
 *
 * 与 TrashView 同一个骨架：标题行 + 滚动列表 + 空状态。刻意**不复用 ListPanel** ——
 * 那边绑定了 kind 筛选、搜索高亮、双击粘贴、收藏、右键菜单一整套活跃列表语义，
 * 片段一条都不适用。
 *
 * 新建与编辑共用同一个就地表单（展开在列表顶部），不弹 modal：片段内容常常是
 * 从别处粘来的一大段，modal 里的 textarea 高度受限，就地展开能占满整屏。
 *
 * 所有平台调用都由 App 注入（与 SettingsView / TrashView 一致），组件不碰 getPlatform。
 */
export interface SnippetViewProps {
  snippets: Snippet[];
  loading: boolean;
  onCreate: (input: SnippetInput) => void;
  onUpdate: (input: SnippetInput) => void;
  onRemove: (id: string) => void;
  onUse: (id: string) => void;
}

/** 表单草稿：id 为 null 表示新建（保存时走 onCreate）。 */
interface Draft {
  id: string | null;
  title: string;
  content: string;
}

const CARD_CLASS =
  'rounded-[16px] border border-line bg-surface p-base shadow-card';
const GHOST_BUTTON_CLASS =
  'min-h-8 shrink-0 rounded-button bg-surface-2 px-snug text-[12px] font-medium text-ink-2 hover:bg-primary-soft hover:text-ink';
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-8 shrink-0 items-center justify-center gap-micro rounded-button bg-primary px-snug text-[12px] font-semibold text-on-primary hover:opacity-90 active:opacity-80';

const INPUT_CLASS =
  'min-h-9 w-full rounded-input border border-line bg-surface-2 px-snug py-tight text-[13px] text-ink placeholder:text-ink-3 focus:border-primary';

/**
 * 就地表单。校验走 snippetView 的纯函数（那边能单测），这里只负责把错误串显示出来。
 * ★ 错误串由本组件持有而不是上抛：输入错了不该触发一次网络请求再回来报错。
 */
function SnippetForm({
  draft,
  onChange,
  onCancel,
  onSave,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const problem = validateSnippet({ title: draft.title, content: draft.content });
    if (problem !== null) {
      setError(problem);
      return;
    }
    setError(null);
    onSave(draft);
  };

  return (
    <div className={cn(CARD_CLASS, 'flex flex-col gap-snug')}>
      <h3 className="text-[14px] font-semibold text-ink">{draft.id === null ? '新建片段' : '编辑片段'}</h3>
      <input
        aria-label="片段标题"
        autoFocus
        // 标题可以留空：snippetLabel 会用内容首行兜底，所以不设 required。
        value={draft.title}
        maxLength={SNIPPET_TITLE_MAX}
        placeholder="标题（可留空，用内容首行代替）"
        onChange={(event) => onChange({ ...draft, title: event.target.value })}
        className={INPUT_CLASS}
      />
      <textarea
        aria-label="片段内容"
        aria-invalid={error !== null}
        value={draft.content}
        maxLength={SNIPPET_CONTENT_MAX}
        rows={5}
        placeholder="片段内容"
        onChange={(event) => onChange({ ...draft, content: event.target.value })}
        className={cn(INPUT_CLASS, 'cc-scroll resize-y font-mono leading-[1.6]')}
      />
      {error !== null ? <p role="alert" className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-tight">
        <span className="text-[12px] tabular-nums text-ink-3">
          {draft.content.length} / {SNIPPET_CONTENT_MAX}
        </span>
        <div className="flex-1" />
        <button type="button" onClick={onCancel} className={GHOST_BUTTON_CLASS}>
          取消
        </button>
        <button
          type="button"
          onClick={submit}
          className={PRIMARY_BUTTON_CLASS}
        >
          保存
        </button>
      </div>
    </div>
  );
}

/** 单条片段：标题 / 预览 / 元信息 + 使用、编辑、删除三个图标按钮。 */
function SnippetRow({
  snippet,
  pending,
  onUse,
  onEdit,
  onRemove,
}: {
  snippet: Snippet;
  pending: boolean;
  onUse: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={cn(CARD_CLASS, 'flex flex-wrap items-start gap-snug')}>
      <div className="flex min-w-0 flex-[1_1_180px] items-start gap-snug">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-button bg-primary-soft text-primary">
          <Bookmark size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-semibold leading-[1.6] text-ink">{snippetLabel(snippet)}</h3>
          <p className="mt-micro line-clamp-2 select-text text-[13px] leading-[1.65] text-ink-2 [overflow-wrap:anywhere]">
            {snippetPreview(snippet.content)}
          </p>
          <div className="mt-tight text-[12px] tabular-nums text-ink-3">
            {snippetMeta(snippet, Date.now())}
          </div>
        </div>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-micro">
        <button
          type="button"
          title="粘贴这条片段"
          onClick={onUse}
          className="inline-flex min-h-8 items-center gap-micro rounded-full bg-primary-soft px-[10px] text-[12px] font-medium text-primary hover:bg-primary hover:text-on-primary"
        >
          <ClipboardPaste size={14} aria-hidden />
          粘贴
        </button>
        <button
          type="button"
          title="编辑"
          aria-label="编辑片段"
          onClick={onEdit}
          className="flex h-8 w-8 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <Pencil size={14} aria-hidden />
        </button>
        <button
          type="button"
          title={pending ? '再次点击确认删除片段' : '删除片段'}
          aria-label={pending ? '确认删除片段' : '删除片段'}
          onClick={onRemove}
          className={cn(
            'flex min-h-8 min-w-8 items-center justify-center rounded-full text-[12px] font-medium',
            pending ? 'bg-accent px-[10px] text-on-accent' : 'text-danger hover:bg-accent-soft',
          )}
        >
          {pending ? '确认删除' : <Trash2 size={14} aria-hidden />}
        </button>
      </div>
    </div>
  );
}

export function SnippetView({
  snippets,
  loading,
  onCreate,
  onUpdate,
  onRemove,
  onUse,
}: SnippetViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  // 排序在渲染期算：snippets 是 App 持有的全表，数量级只有几十条，不值得再加一层缓存失效逻辑。
  const ordered = useMemo(() => sortSnippets(snippets), [snippets]);

  // 二次确认 3 秒后自动复位（与回收站 / Ctrl+Delete 同一节奏）。
  useEffect(() => {
    if (pendingRemove === null) return;
    const timer = setTimeout(() => setPendingRemove(null), SNIPPET_CONFIRM_TTL_MS);
    return () => clearTimeout(timer);
  }, [pendingRemove]);

  function openForm(next: Draft) {
    setPendingRemove(null);
    setDraft(next);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  const save = (next: Draft) => {
    const input: SnippetInput = next.id === null
      ? { title: next.title.trim(), content: next.content }
      : { id: next.id, title: next.title.trim(), content: next.content };
    if (next.id === null) onCreate(input);
    else onUpdate(input);
    setDraft(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-tight px-base py-snug min-[860px]:px-comfortable">
        <h2 className="text-[22px] font-semibold text-ink">片段库</h2>
        <span className="rounded-full bg-surface-2 px-tight py-[3px] text-[12px] font-medium tabular-nums text-ink-2">{snippets.length} 条</span>
        <button
          type="button"
          onClick={() => openForm({ id: null, title: '', content: '' })}
          className={cn(PRIMARY_BUTTON_CLASS, 'ml-auto')}
        >
          <Plus size={15} aria-hidden />
          新建片段
        </button>
      </div>

      <div ref={scrollRef} className="cc-scroll min-h-0 flex-1 overflow-y-auto px-base pb-base pt-micro min-[860px]:px-comfortable">
        {draft !== null ? (
          <div className="mb-snug">
            <SnippetForm
              key={draft.id ?? 'new'}
              draft={draft}
              onChange={setDraft}
              onCancel={() => setDraft(null)}
              onSave={save}
            />
          </div>
        ) : null}

        {ordered.length === 0 ? (
          loading ? (
            <p role="status" className="py-snug text-center text-[12px] text-ink-3">正在读取片段…</p>
          ) : (
            <p className={cn(CARD_CLASS, 'text-center text-[13px] leading-[1.7] text-ink-2')}>
              {emptySnippetHint()}
            </p>
          )
        ) : (
          <div className="flex flex-col gap-snug">
            {ordered.map((snippet) => (
              <SnippetRow
                key={snippet.id}
                snippet={snippet}
                pending={pendingRemove === snippet.id}
                onUse={() => onUse(snippet.id)}
                onEdit={() =>
                  openForm({ id: snippet.id, title: snippet.title, content: snippet.content })
                }
                onRemove={() => {
                  if (pendingRemove === snippet.id) {
                    setPendingRemove(null);
                    // 正在编辑的那条被删掉时收起表单，否则保存会打到一个不存在的 id 上。
                    setDraft((cur) => (cur?.id === snippet.id ? null : cur));
                    onRemove(snippet.id);
                  } else {
                    setPendingRemove(snippet.id);
                  }
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
