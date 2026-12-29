import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search } from 'lucide-react';
import {
  filterPaletteActions,
  groupPaletteActions,
  highlightPaletteLabel,
  paletteKey,
  paletteSelection,
  shortcutKeys,
  type PaletteAction,
} from './actionPaletteLogic';
import { cn } from './util';

export type { PaletteAction } from './actionPaletteLogic';

export interface ActionPaletteProps {
  /** 外层快捷键负责打开。也可在已打开时才挂载组件。 */
  open?: boolean;
  actions: readonly PaletteAction[];
  onExecute: (id: string) => void;
  onClose: () => void;
}

export function ActionPalette(props: ActionPaletteProps) {
  if (props.open === false) return null;
  return <PaletteDialog {...props} />;
}

function PaletteDialog({ actions, onExecute, onClose }: ActionPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const selected = useRef<HTMLDivElement>(null);
  const listId = useId();
  const groups = useMemo(() => groupPaletteActions(filterPaletteActions(actions, query)), [actions, query]);
  const rows = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const active = paletteSelection(rows, activeId);
  const optionId = (action: PaletteAction) => listId + '-' + encodeURIComponent(action.id);

  useEffect(() => {
    const previous = document.activeElement;
    const field = input.current;
    const dismiss = close.current;
    field?.focus();
    return () => {
      // 如命令已经打开其他对话框，保留新对话框的焦点。
      const focused = document.activeElement;
      if (previous instanceof HTMLElement && (focused === document.body || focused === field || focused === dismiss)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [active?.id, query]);

  function execute(action: PaletteAction | null) {
    if (!action || action.disabled) return;
    onClose();
    onExecute(action.id);
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    // 拦截所有冒泡到工作台的按键，保留输入法选词和普通编辑的浏览器默认行为。
    event.stopPropagation();
    const key = paletteKey(event.nativeEvent);
    if (key === 'none' || (key === 'execute' && event.target === close.current)) return;
    event.preventDefault();
    if (key === 'close') onClose();
    else if (key === 'cycleFocus') (event.target === input.current ? close : input).current?.focus();
    else if (key === 'execute') {
      if (!event.repeat) execute(active);
    } else {
      input.current?.focus();
      const next = paletteSelection(rows, active?.id ?? null, key === 'previous' ? -1 : 1);
      setActiveId(next?.id ?? null);
    }
  }

  const dialog = (
    <div
      className="cc-no-drag cc-fade fixed inset-0 z-[90] flex items-center justify-center bg-scrim p-snug"
      onKeyDown={handleKey}
      onMouseDown={(event) => {
        if (event.target !== input.current && !close.current?.contains(event.target as Node)) event.preventDefault();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        className="cc-pop flex max-h-[80vh] w-full max-w-[460px] flex-col overflow-hidden rounded-card border border-line-strong bg-glass text-[13px] text-ink shadow-panel backdrop-blur-xl"
      >
        <header className="flex shrink-0 items-center gap-tight border-b border-line bg-surface px-snug py-tight">
          <Search size={17} className="shrink-0 text-ink-2" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-label="搜索命令"
            aria-controls={listId}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={active ? optionId(active) : undefined}
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-input border border-transparent bg-transparent px-[4px] py-[6px] text-ink outline-none placeholder:text-ink-3 focus:border-primary"
            placeholder="搜索命令、类别或快捷键"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveId(null);
            }}
          />
          <button
            ref={close}
            type="button"
            aria-label="关闭命令面板"
            className="cc-control bg-transparent px-[4px]"
            onClick={onClose}
          >
            <kbd className="cc-keycap">Esc</kbd>
          </button>
        </header>
        <div id={listId} role="listbox" aria-label="可用命令" className="cc-scroll min-h-0 overflow-y-auto p-tight">
          {groups.map(({ category, entries }) => (
            <div key={category} role="group" aria-label={category}>
              <div className="px-tight py-[6px] text-[11px] font-semibold text-ink">{category}</div>
              {entries.map((action) => {
                const current = active?.id === action.id;
                return (
                  <div
                    key={action.id}
                    id={optionId(action)}
                    ref={current ? selected : undefined}
                    role="option"
                    aria-selected={current}
                    aria-disabled={action.disabled || undefined}
                    className={cn(
                      'flex items-center gap-tight rounded-button px-tight py-tight',
                      current ? 'bg-primary-soft ring-1 ring-primary' : 'bg-transparent',
                      action.disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                    )}
                    onMouseMove={() => {
                      if (!action.disabled && !current) setActiveId(action.id);
                    }}
                    onClick={() => execute(action)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate', action.danger ? 'text-danger-ink' : 'text-ink')} title={action.label}>
                        {highlightPaletteLabel(action.label, query).map((part, i) =>
                          part.hit ? <strong key={i} className="underline">{part.text}</strong> : part.text,
                        )}
                      </div>
                      {action.subtitle && (
                        <div className="truncate text-[11px] text-ink" title={action.subtitle}>{action.subtitle}</div>
                      )}
                    </div>
                    {shortcutKeys(action.shortcut).map((key, i) => <kbd className="cc-keycap" key={i}>{key}</kbd>)}
                    {current && <CornerDownLeft size={14} aria-hidden className="shrink-0 text-ink" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {!rows.length && <div role="status" className="p-snug text-center">没有匹配的命令</div>}
        <footer className="flex shrink-0 items-center gap-tight border-t border-line bg-surface px-snug py-tight text-[11px] text-ink-2">
          <kbd className="cc-keycap">↑ ↓</kbd>选择
          <kbd className="cc-keycap">Enter</kbd>执行
          <span className="flex-1 text-right">{rows.length} 个命令</span>
        </footer>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
}
