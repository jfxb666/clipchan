import { forwardRef, useId, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, HelpCircle, Search, X } from 'lucide-react';
import { parseSearch } from '../logic/searchQuery';
import { SEARCH_SYNTAX_HINTS, formatSearchErrors, looksLikeAdvancedQuery } from './searchHints';
import { fadeMotion, useRespectReducedMotion } from './motion';
import { cn } from './util';

const actionClass =
  'flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink';

/**
 * 顶部搜索框（spec §6.3）。
 * 输入交给 store 的 setQuery（120ms 防抖），这里只负责输入体验：
 * ↓ 从搜索框跳到列表。Esc 不在这里管，交给全局键盘表（见 keymap.ts）。
 * 用 forwardRef 把真实 input 暴露给 App，Ctrl+F 才能直接聚焦。
 *
 * 语法反馈也在这里做：解析器不抛异常（边打边搜时中间态随时非法），
 * 只把原因写进 errors，所以由输入框自己再解析一次拿到 errors 显示，
 * 这样不必给 SearchBar 加必填 props，App/WidgetView 的调用点一行都不用改。
 */
export const SearchBar = forwardRef<
  HTMLInputElement,
  {
    value: string;
    onChange: (value: string) => void;
    onArrowDown?: () => void;
    onEnter?: () => void;
    placeholder?: string;
    className?: string;
    /** 主窗口按需开启，窄小组件默认不占用输入区。 */
    showShortcutHint?: boolean;
  }
>(function SearchBar({
  value,
  onChange,
  onArrowDown,
  onEnter,
  placeholder = '搜索剪贴板…',
  className,
  showShortcutHint = false,
}, ref) {
  const errors = useMemo(() => parseSearch(value).errors, [value]);
  const errorText = formatSearchErrors(errors);
  const errorId = useId();
  // P3 动效层（e 项）：搜索语法提示（?）进出。动机：用户打出 re:/AND 这类高级语法时
  //   冒出「可查语法」的入口，150ms 淡入把它轻轻带到视线里，输入清掉再淡出——
  //   反馈「提示为什么出现、为什么消失」，不是常驻装饰。★ 该元素跟随查询内容出现
  //   （不是聚焦触发）：搜索框固定 34px 高、没有独立的语法提示条，聚焦时的提示只有
  //   placeholder 与这个 ? 图标；reduced-motion 时退化为直接出现/消失。
  const reduced = useRespectReducedMotion();

  return (
    <div
      className={cn(
        'cc-no-drag group/search flex h-[34px] min-w-0 items-center gap-tight rounded-[12px] border border-line bg-surface pl-snug pr-tight shadow-card',
        'focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary-soft motion-safe:transition-[border-color,box-shadow]',
        className,
      )}
    >
      <Search size={15} strokeWidth={1.8} className="shrink-0 text-ink-3 group-focus-within/search:text-primary" aria-hidden />
      <input
        ref={ref}
        data-cc-search=""
        aria-label={placeholder}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            onArrowDown?.();
            if (onArrowDown) event.stopPropagation();
          } else if (event.key === 'Enter' && onEnter) {
            event.preventDefault();
            event.stopPropagation();
            onEnter();
          }
          // ★ Esc 不在这里处理：全局键盘表（keymap.ts）是唯一所有者。
          //   这里以前也接一次 Esc 并调 onEscape，与全局那条叠成"一次按键关两次"（BL-1），
          //   而浮层开着时两条路径还会互相抢关窗顺序。输入框只保留 ↓ 跳出列表这一件事。
        }}
        className="h-full w-full min-w-0 flex-1 bg-transparent text-[13px] text-ink caret-primary outline-none placeholder:text-ink-3"
      />
      {showShortcutHint && !value ? (
        <kbd
          aria-hidden
          className="hidden h-[20px] shrink-0 items-center rounded-[6px] border border-line bg-surface-2 px-[6px] font-sans text-[11px] font-medium leading-none text-ink-3 sm:inline-flex group-focus-within/search:hidden"
        >
          Ctrl+F
        </kbd>
      ) : null}
      {/* 语法提示只走图标 + title：搜索框固定 34px 高，多一行文本会把顶部栏撑高，
          连带主面板与小组件两处布局一起走形。 */}
      <AnimatePresence initial={false}>
        {looksLikeAdvancedQuery(value) ? (
          <motion.button
            key="syntax-hint"
            type="button"
            title={SEARCH_SYNTAX_HINTS.join('\n')}
            aria-label="搜索语法速查"
            className={actionClass}
            {...fadeMotion(reduced)}
          >
            <HelpCircle size={13} aria-hidden />
          </motion.button>
        ) : null}
      </AnimatePresence>
      {errors.length > 0 ? (
        <span className="shrink-0 text-danger" title={errorText}>
          <AlertTriangle size={13} aria-hidden />
          <span id={errorId} className="sr-only">{errorText}</span>
        </span>
      ) : null}
      {value ? (
        <button
          type="button"
          title="清空搜索"
          aria-label="清空搜索"
          onClick={() => onChange('')}
          className={actionClass}
        >
          <X size={13} aria-hidden />
        </button>
      ) : null}
    </div>
  );
});
