import { forwardRef, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle, Search, X } from 'lucide-react';
import { parseSearch } from '../logic/searchQuery';
import { SEARCH_SYNTAX_HINTS, formatSearchErrors, looksLikeAdvancedQuery } from './searchHints';
import { cn } from './util';

export const SearchBar = forwardRef<HTMLInputElement, {
  value: string;
  onChange: (value: string) => void;
  onArrowDown?: () => void;
  errors?: string[];
  placeholder?: string;
  className?: string;
}>(function SearchBar({ value, onChange, onArrowDown, errors, placeholder = '搜索剪贴板…', className }, ref) {
  const errorText = useMemo(() => formatSearchErrors(errors ?? parseSearch(value).errors), [value, errors]);
  const [showHints, setShowHints] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const hintsId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!showHints) return;
    const dismiss = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setShowHints(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      event.stopPropagation();
      event.preventDefault();
      setShowHints(false);
      root.current?.querySelector('input')?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [showHints]);

  return (
    <div ref={root} className={cn('cc-no-drag relative min-w-0', className)}>
      <div className="flex h-[34px] items-center gap-[4px] rounded-input border border-line-strong bg-surface px-tight focus-within:border-primary">
        <Search size={14} className="shrink-0 text-ink-2" aria-hidden />
        <input
          ref={ref}
          data-cc-search=""
          value={value}
          aria-label="搜索剪贴板"
          aria-describedby={errorText ? errorId : undefined}
          aria-invalid={!!errorText}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'ArrowDown' && onArrowDown) {
              event.preventDefault();
              event.stopPropagation();
              onArrowDown();
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
        />
        {value ? (
          <button
            type="button"
            aria-label="清空搜索"
            title="清空搜索"
            onClick={() => {
              onChange('');
              root.current?.querySelector('input')?.focus();
            }}
            className="shrink-0 rounded-button p-[5px] text-ink-2 hover:bg-surface-2"
          >
            <X size={14} aria-hidden />
          </button>
        ) : <kbd className="cc-keycap shrink-0">Ctrl+F</kbd>}
        <button
          type="button"
          title="搜索语法速查"
          aria-label="搜索语法速查"
          aria-expanded={showHints}
          aria-controls={showHints ? hintsId : undefined}
          onClick={() => setShowHints((open) => !open)}
          className={cn('shrink-0 rounded-button p-[5px] hover:bg-surface-2', looksLikeAdvancedQuery(value) ? 'text-primary' : 'text-ink-2')}
        >
          <HelpCircle size={15} aria-hidden />
        </button>
      </div>
      {errorText && (
        <div id={errorId} role="status" className="mt-[2px] flex items-center gap-[4px] text-[11px] text-danger-ink">
          <AlertTriangle size={13} aria-hidden className="shrink-0" />
          <span className="truncate" title={errorText}>{errorText}</span>
        </div>
      )}
      {showHints && (
        <div id={hintsId} role="region" aria-label="搜索语法" style={{ width: 'min(284px, 100vw - 104px)', maxHeight: '48vh' }}
          className="cc-pop cc-scroll absolute left-0 top-full z-40 mt-[4px] overflow-y-auto rounded-card border border-line-strong bg-surface p-snug text-[12px] text-ink shadow-panel">
          <div className="mb-tight flex items-center justify-between">
            <strong>搜索语法速查</strong>
            <button type="button" onClick={() => setShowHints(false)} aria-label="关闭速查" className="rounded-button p-[3px] hover:bg-surface-2">
              <X size={14} aria-hidden />
            </button>
          </div>
          {SEARCH_SYNTAX_HINTS.map((hint) => {
            const split = hint.lastIndexOf(' ');
            return (
              <div key={hint} className="flex items-center justify-between gap-tight py-[2px]">
                <code className="font-mono">{hint.slice(0, split)}</code>
                <span className="text-ink-2">{hint.slice(split + 1)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
