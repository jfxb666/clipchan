import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { Check, CircleAlert, TriangleAlert } from 'lucide-react';
import type { ToastAction, ToastTone } from './toastText';
import { PILL_SPRING, riseMotion, useRespectReducedMotion } from './motion';
import { cn } from './util';

/** 单条浮层提示。与 store 里的 Toast 结构一致（这里不 import store，保持组件可单测）。 */
export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  /** 可点动作（撤销）；没给就只渲染纯文案。 */
  action?: ToastAction;
}

const TONES = {
  ok: { icon: Check, badge: 'bg-primary-soft text-primary', text: 'text-ink' },
  warn: { icon: TriangleAlert, badge: 'bg-accent-soft text-danger', text: 'text-danger' },
  error: { icon: CircleAlert, badge: 'bg-accent text-on-accent', text: 'text-danger' },
};

/** 文案关闭区与撤销按钮保持为同级节点，避免点击撤销时重复关闭。 */
export function Toast({
  toast,
  onDismiss,
  className,
}: {
  toast: ToastItem;
  onDismiss?: (id: number) => void;
  className?: string;
}) {
  const reduced = useRespectReducedMotion();
  const present = useIsPresent();
  const { icon: Icon, badge, text } = TONES[toast.tone];
  const message = (
    <span className="flex min-h-7 items-center gap-tight">
      <span className={cn('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full', badge)}>
        <Icon size={15} aria-hidden />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{toast.text}</span>
    </span>
  );
  return (
    <motion.div
      role="status"
      className={cn(
        'cc-no-drag flex w-fit max-w-[min(420px,100%)] items-center gap-tight rounded-[22px] border border-line bg-glass py-[6px] pl-tight text-[13px] leading-[1.5] shadow-float backdrop-blur-xl',
        toast.action ? 'pr-tight' : 'pr-base',
        present ? 'pointer-events-auto' : 'pointer-events-none',
        text,
        className,
      )}
      {...riseMotion(reduced, PILL_SPRING)}
    >
      {onDismiss ? (
        <button
          type="button"
          title="关闭提示"
          disabled={!present}
          onClick={() => onDismiss(toast.id)}
          className="cc-no-drag min-w-0 flex-1 rounded-[14px] text-left"
        >
          {message}
        </button>
      ) : (
        message
      )}

      {toast.action ? (
        <button
          type="button"
          disabled={!present}
          onClick={() => {
            // 点撤销后立刻收掉这条提示：撤销的结果由 store 另弹一条（成功 / 部分失败），
            // 留着旧的「已删除 N 条」会与结果提示并排出现，看着像没生效。
            onDismiss?.(toast.id);
            toast.action?.onClick();
          }}
          className="cc-no-drag min-h-7 shrink-0 rounded-full bg-primary-soft px-snug text-[12px] font-semibold text-primary shadow-edge hover:bg-surface-2 hover:text-ink motion-safe:transition-colors motion-safe:duration-150"
        >
          {toast.action.label}
        </button>
      ) : null}
    </motion.div>
  );
}

/** 保持容器挂载，最后一条提示移除时也能完成退场。 */
export function ToastStack({
  toasts,
  onDismiss,
  className,
}: {
  toasts: ToastItem[];
  onDismiss?: (id: number) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        // 显式写出 comfortable 的 24px，方便 cn 合并调用方用于避让底栏的 bottom-* 类。
        'cc-no-drag pointer-events-none absolute bottom-[24px] left-1/2 z-50 flex w-[calc(100%-24px)] max-w-[420px] -translate-x-1/2 flex-col items-center gap-tight',
        className,
      )}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />
        ))}
      </AnimatePresence>
    </div>
  );
}
