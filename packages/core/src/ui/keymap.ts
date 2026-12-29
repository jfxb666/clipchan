/** 全局快捷键按焦点归属解析。文本编辑优先，只有搜索框额外支持历史导航。 */
export interface KeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface KeyContext {
  /** 焦点在搜索框里（元素带 data-cc-search）。 */
  inSearch: boolean;
  /** input、textarea、select 或 contentEditable。 */
  inEditable?: boolean;
  /** 当前选中集（取第一条做 Ctrl+D）。 */
  selectedIds: string[];
  /**
   * ★ 有浮层正开着（右键菜单 / 整理弹窗 / 全文大图 / OCR / 二维码 / AI 助手页）。
   * 浮层自己会接 Esc，全局表这时候必须让路：否则一次按键既关掉浮层又关掉整个面板，
   * 用户想撤一步就丢了视线（审计 BL-1「Esc 双关」）。
   */
  overlayOpen: boolean;
  /** ★ 「整理」整页视图开着：Esc 先退出整理，回到列表，不关面板。 */
  organizeOpen: boolean;
}

export type KeyAction =
  | { type: 'hide' }
  | { type: 'close-organize' }
  | { type: 'focus-search' }
  | { type: 'toggle-palette' }
  | { type: 'toggle-inspector' }
  | { type: 'pin-to-screen' }
  | { type: 'enqueue-stack' }
  | { type: 'merge' }
  | { type: 'pin'; id: string }
  | { type: 'clear-unpinned' }
  | { type: 'remove-selected' }
  | { type: 'move'; delta: number; fromSearch?: boolean }
  | { type: 'copy' }
  | { type: 'paste' }
  | { type: 'paste-plain' }
  | { type: 'paste-index'; index: number }
  | { type: 'undo' }
  | { type: 'none' };

/** 该动作是否需要 preventDefault（'none' 不拦，让输入框照常收字符）。 */
export function shouldPreventDefault(action: KeyAction): boolean {
  return action.type !== 'none';
}

export function resolveKey(event: KeyEventLike, ctx: KeyContext): KeyAction {
  const mod = Boolean(event.ctrlKey || event.metaKey);
  const key = event.key;

  if (key === 'Escape') {
    // ★ 让路顺序：浮层 > 整理页 > 面板。浮层由它自己的监听器关，这里给 none
    //   就是"全局表什么都不做"；整理页没有自己的监听器，所以给它一个动作。
    if (ctx.overlayOpen) return { type: 'none' };
    if (ctx.organizeOpen) return { type: 'close-organize' };
    return { type: 'hide' };
  }
  const letter = key.toLowerCase();
  const plain = !mod && !event.altKey && !event.shiftKey;
  if (mod && letter === 'f') return { type: 'focus-search' };
  if (ctx.inEditable && !ctx.inSearch) return { type: 'none' };
  if (ctx.overlayOpen || ctx.organizeOpen || event.altKey) return { type: 'none' };

  if (mod && letter === 'k') return { type: 'toggle-palette' };
  if (mod && key === '\\') return { type: 'toggle-inspector' };
  if (mod && key === 'Delete') return { type: 'clear-unpinned' };
  if (mod && event.shiftKey && key === 'Enter') return { type: 'paste-plain' };
  if (plain && key === 'Enter') return { type: 'paste' };
  if (plain && (key === 'ArrowDown' || key === 'ArrowUp')) {
    const delta = key === 'ArrowDown' ? 1 : -1;
    return ctx.inSearch ? { type: 'move', delta, fromSearch: true } : { type: 'move', delta };
  }
  if (mod && letter === 'm') return { type: 'merge' };
  if (mod && letter === 'd') {
    const id = ctx.selectedIds[0];
    return id ? { type: 'pin', id } : { type: 'none' };
  }
  // 搜索框保留普通 Delete、空格、数字以及输入法和系统剪贴板操作。
  if (ctx.inSearch) return { type: 'none' };

  if (plain && key === ' ') return { type: 'toggle-inspector' };
  if (mod && letter === 't') return { type: 'pin-to-screen' };
  if (mod && event.shiftKey && letter === 's') return { type: 'enqueue-stack' };
  if (plain && key === 'Delete') return { type: 'remove-selected' };
  if (mod && letter === 'z') return { type: 'undo' };
  if (mod && letter === 'c' && ctx.selectedIds.length) return { type: 'copy' };
  if (mod && event.shiftKey && letter === 'v') return { type: 'paste-plain' };
  if (plain && /^[1-9]$/.test(key)) return { type: 'paste-index', index: Number(key) };
  return { type: 'none' };
}
