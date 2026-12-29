/**
 * 全局键盘表单测（计划 Task 9 步骤 ⑦）。
 *
 * 仓库没有 jsdom / @testing-library，所以断言的是纯函数动作，不是真实 keydown。
 * 判定顺序本身是行为的一部分，因此顺序相关的用例都显式钉住。
 */
import { describe, expect, it } from 'vitest';
import { resolveKey, shouldPreventDefault, type KeyAction, type KeyContext } from './keymap';

const ctx = (
  inSearch: boolean,
  selectedIds: string[] = [],
  extra: Partial<Pick<KeyContext, 'overlayOpen' | 'organizeOpen' | 'inEditable'>> = {},
): KeyContext => ({ inSearch, selectedIds, overlayOpen: false, organizeOpen: false, ...extra });
const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}) => ({
  key: k,
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
});

describe('resolveKey', () => {
  it('Escape → hide', () => {
    expect(resolveKey(key('Escape'), ctx(false))).toEqual({ type: 'hide' });
  });

  // ★ BL-1「Esc 双关」的回归钉：浮层开着时全局表必须让路，否则一次按键
  //   既关掉浮层（浮层自己的监听器）又关掉面板（hide），用户撤一步就丢了整个界面。
  it('★ Escape 在浮层开着时让路（none），不关面板', () => {
    // 浮层由调用方如实上报（右键菜单 / 整理弹窗 / 全文大图 / OCR / 二维码 / AI 助手页）。
    expect(resolveKey(key('Escape'), ctx(false, [], { overlayOpen: true }))).toEqual({
      type: 'none',
    });
    // 焦点在搜索框里也一样让路：搜索框曾经自己接了一次 Esc，与这条叠成双关。
    expect(resolveKey(key('Escape'), ctx(true, [], { overlayOpen: true }))).toEqual({ type: 'none' });
  });

  it('★ Escape 在「整理」页时先退出整理，不关面板', () => {
    expect(resolveKey(key('Escape'), ctx(false, [], { organizeOpen: true }))).toEqual({
      type: 'close-organize',
    });
  });

  it('★ Escape 让路顺序：整理页里还开着浮层时，浮层优先（none）', () => {
    expect(
      resolveKey(key('Escape'), ctx(false, [], { overlayOpen: true, organizeOpen: true })),
    ).toEqual({ type: 'none' });
  });

  it('浮层打开时保留查找，禁止删除底下的记录', () => {
    expect(resolveKey(key('f', { ctrl: true }), ctx(false, [], { overlayOpen: true }))).toEqual({
      type: 'focus-search',
    });
    expect(resolveKey(key('Delete'), ctx(false, ['a'], { overlayOpen: true }))).toEqual({
      type: 'none',
    });
  });

  it('Ctrl+F / Cmd+F → focus-search（大小写都认）', () => {
    expect(resolveKey(key('f', { ctrl: true }), ctx(false))).toEqual({ type: 'focus-search' });
    expect(resolveKey(key('F', { meta: true }), ctx(false))).toEqual({ type: 'focus-search' });
  });

  it('Ctrl+M → merge', () => {
    expect(resolveKey(key('m', { ctrl: true }), ctx(false))).toEqual({ type: 'merge' });
  });

  it('Ctrl+D → pin 取选中集第一条', () => {
    expect(resolveKey(key('d', { ctrl: true }), ctx(false, ['a', 'b']))).toEqual({ type: 'pin', id: 'a' });
  });

  it('Ctrl+D 但没有选中 → none', () => {
    expect(resolveKey(key('d', { ctrl: true }), ctx(false))).toEqual({ type: 'none' });
  });

  it('Delete → remove-selected，Ctrl+Delete → clear-unpinned', () => {
    expect(resolveKey(key('Delete'), ctx(false))).toEqual({ type: 'remove-selected' });
    expect(resolveKey(key('Delete', { ctrl: true }), ctx(false))).toEqual({ type: 'clear-unpinned' });
  });

  it('搜索框内 ↑ / ↓ 带 fromSearch 跳出到列表', () => {
    expect(resolveKey(key('ArrowDown'), ctx(true))).toEqual({ type: 'move', delta: 1, fromSearch: true });
    expect(resolveKey(key('ArrowUp'), ctx(true))).toEqual({ type: 'move', delta: -1, fromSearch: true });
  });

  it('搜索框编辑按键交给输入框', () => {
    for (const k of ['a', 'Delete', 'ArrowLeft', 'ArrowRight', ' ', '1']) {
      expect(resolveKey(key(k), ctx(true, ['a']))).toEqual({ type: 'none' });
    }
  });

  it('列表内 ↑ / ↓ 不带 fromSearch，Enter → paste', () => {
    expect(resolveKey(key('ArrowDown'), ctx(false))).toEqual({ type: 'move', delta: 1 });
    expect(resolveKey(key('ArrowUp'), ctx(false))).toEqual({ type: 'move', delta: -1 });
    expect(resolveKey(key('Enter'), ctx(false))).toEqual({ type: 'paste' });
  });

  it('列表内普通字符 → none', () => {
    expect(resolveKey(key('a'), ctx(false))).toEqual({ type: 'none' });
    expect(resolveKey(key(' '), ctx(false))).toEqual({ type: 'toggle-inspector' });
  });

  it('顺序：搜索框内 Ctrl+M 仍是 merge（修饰键先判，不被 inSearch 吞掉）', () => {
    expect(resolveKey(key('m', { ctrl: true }), ctx(true))).toEqual({ type: 'merge' });
    expect(resolveKey(key('Escape'), ctx(true))).toEqual({ type: 'hide' });
  });

  it('顺序：无选中时的 Ctrl+Delete 仍是 clear-unpinned 而非 none', () => {
    expect(resolveKey(key('Delete', { ctrl: true }), ctx(true))).toEqual({ type: 'clear-unpinned' });
  });

  it('Ctrl+Z / Cmd+Z → undo（大小写都认）', () => {
    expect(resolveKey(key('z', { ctrl: true }), ctx(false))).toEqual({ type: 'undo' });
    expect(resolveKey(key('Z', { meta: true }), ctx(false))).toEqual({ type: 'undo' });
  });

  it('搜索框内 Ctrl+Z 不触发撤销（那是输入框自己的撤销输入）', () => {
    expect(resolveKey(key('z', { ctrl: true }), ctx(true))).toEqual({ type: 'none' });
  });

  it('不带修饰键的 z 在列表里也不触发 undo', () => {
    expect(resolveKey(key('z'), ctx(false))).toEqual({ type: 'none' });
  });

  it('Ctrl+C / Cmd+C 有选中 → copy（大小写都认）', () => {
    expect(resolveKey(key('c', { ctrl: true }), ctx(false, ['a']))).toEqual({ type: 'copy' });
    expect(resolveKey(key('C', { meta: true }), ctx(false, ['a']))).toEqual({ type: 'copy' });
    expect(resolveKey(key('c', { meta: true }), ctx(false, ['a', 'b']))).toEqual({ type: 'copy' });
  });

  it('Ctrl+C 没有选中 → none（没东西可复制就不拦按键）', () => {
    expect(resolveKey(key('c', { ctrl: true }), ctx(false))).toEqual({ type: 'none' });
    expect(resolveKey(key('c', { meta: true }), ctx(false))).toEqual({ type: 'none' });
  });

  it('搜索框内 Ctrl+C 不拦（那是输入框自己的复制，与 Ctrl+Z 同一约定）', () => {
    expect(resolveKey(key('c', { ctrl: true }), ctx(true, ['a']))).toEqual({ type: 'none' });
    expect(resolveKey(key('C', { meta: true }), ctx(true))).toEqual({ type: 'none' });
  });

  it('不带修饰键的 c 在列表里也不触发 copy', () => {
    expect(resolveKey(key('c'), ctx(false, ['a']))).toEqual({ type: 'none' });
    expect(resolveKey(key('C'), ctx(false, ['a']))).toEqual({ type: 'none' });
  });

  it('Ctrl+Shift+V → paste-plain（大小写都认）', () => {
    expect(resolveKey(key('v', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'paste-plain' });
    expect(resolveKey(key('V', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'paste-plain' });
    expect(resolveKey(key('V', { meta: true, shift: true }), ctx(false))).toEqual({ type: 'paste-plain' });
  });

  it('Ctrl+Shift+Enter → paste-plain', () => {
    expect(resolveKey(key('Enter', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'paste-plain' });
  });

  it('Ctrl+V 不拦（留给浏览器 / 输入框自己的粘贴）', () => {
    expect(resolveKey(key('v', { ctrl: true }), ctx(false))).toEqual({ type: 'none' });
  });

  it('新增的 paste-plain 不影响 mod+M / mod+D / mod+Z', () => {
    expect(resolveKey(key('m', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'merge' });
    expect(resolveKey(key('d', { ctrl: true, shift: true }), ctx(false, ['a']))).toEqual({ type: 'pin', id: 'a' });
    expect(resolveKey(key('z', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'undo' });
  });

  it('搜索框内 Ctrl+Shift+V 不拦（输入框优先，与 Ctrl+Z 同一约定）', () => {
    expect(resolveKey(key('v', { ctrl: true, shift: true }), ctx(true))).toEqual({ type: 'none' });
  });
});

describe('搜索与普通编辑框的按键隔离矩阵', () => {
  const cases: { name: string; event: ReturnType<typeof key>; search: KeyAction }[] = [
    { name: 'Enter', event: key('Enter'), search: { type: 'paste' } },
    { name: 'Ctrl+Shift+Enter', event: key('Enter', { ctrl: true, shift: true }), search: { type: 'paste-plain' } },
    { name: 'Delete', event: key('Delete'), search: { type: 'none' } },
    { name: 'Ctrl+Delete', event: key('Delete', { ctrl: true }), search: { type: 'clear-unpinned' } },
    { name: 'Space', event: key(' '), search: { type: 'none' } },
    { name: '↑', event: key('ArrowUp'), search: { type: 'move', delta: -1, fromSearch: true } },
    { name: '↓', event: key('ArrowDown'), search: { type: 'move', delta: 1, fromSearch: true } },
    { name: 'Ctrl+K', event: key('k', { ctrl: true }), search: { type: 'toggle-palette' } },
    { name: 'Ctrl+\\', event: key('\\', { ctrl: true }), search: { type: 'toggle-inspector' } },
    ...Array.from('123456789', (name) => ({ name, event: key(name), search: { type: 'none' as const } })),
  ];

  it.each(cases)('$name 在真实搜索输入框与其他编辑框中按各自规则派发', ({ event, search }) => {
    const inSearch = resolveKey(event, ctx(true, ['current'], { inEditable: true }));
    const inEditor = resolveKey(event, ctx(false, ['current'], { inEditable: true }));
    expect(inSearch).toEqual(search);
    expect(shouldPreventDefault(inSearch)).toBe(search.type !== 'none');
    expect(inEditor).toEqual({ type: 'none' });
    expect(shouldPreventDefault(inEditor)).toBe(false);
  });
});

describe('数字键速贴（v1.2 A1）', () => {
  it('★ 非搜索态按 1-9 → paste-index（面板主列表第 N 条）', () => {
    expect(resolveKey(key('1'), ctx(false, ['a']))).toEqual({ type: 'paste-index', index: 1 });
    expect(resolveKey(key('9'), ctx(false, ['a']))).toEqual({ type: 'paste-index', index: 9 });
  });
  it('搜索态/浮层开时数字不触发（在输入框打数字不能被抢走）', () => {
    expect(resolveKey(key('1'), ctx(true, ['a']))).toEqual({ type: 'none' });
    expect(resolveKey(key('5'), { inSearch: false, selectedIds: [], overlayOpen: true, organizeOpen: false })).toEqual({ type: 'none' });
  });
  it('★ 焦点在输入框（inEditable）里按 1-9 → none：数字是内容不是指令', () => {
    // 设置 / 片段 / 优化等页面的文本框（AI 表单、自定义动作、historyLimit 等），
    // 里面打的数字必须原样落进输入框，不能被劫持成「贴第 N 条」。
    for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      expect(resolveKey(key(d), ctx(false, ['a'], { inEditable: true }))).toEqual({ type: 'none' });
    }
  });
  it('★ inEditable 让路与浮层/整理无关：两者都没开时也照样让路', () => {
    // 显式钉住 overlayOpen / organizeOpen 都为 false，让路的唯一原因就是 inEditable。
    expect(
      resolveKey(key('7'), {
        inSearch: false,
        selectedIds: [],
        overlayOpen: false,
        organizeOpen: false,
        inEditable: true,
      }),
    ).toEqual({ type: 'none' });
  });
  it('普通编辑框仅放行 Esc 与查找，组合键也不劫持', () => {
    const editing = ctx(false, ['a'], { inEditable: true });
    for (const k of ['Enter', 'Delete', ' ', '1', 'ArrowUp', 'ArrowDown', 'k', 't', 's', '\\', 'd', 'm', 'c', 'z']) {
      for (const mods of [{}, { ctrl: true }, { meta: true, shift: true }]) {
        expect(resolveKey(key(k, mods), editing)).toEqual({ type: 'none' });
      }
    }
    expect(resolveKey(key('Escape'), editing)).toEqual({ type: 'hide' });
    expect(resolveKey(key('f', { ctrl: true }), editing)).toEqual({ type: 'focus-search' });
  });

  it('搜索框与列表均可粘贴、打开动作和预览', () => {
    for (const inSearch of [true, false]) {
      const context = ctx(inSearch, ['a'], { inEditable: inSearch });
      expect(resolveKey(key('Enter'), context)).toEqual({ type: 'paste' });
      expect(resolveKey(key('Enter', { ctrl: true, shift: true }), context)).toEqual({ type: 'paste-plain' });
      expect(resolveKey(key('K', { ctrl: true }), context)).toEqual({ type: 'toggle-palette' });
      expect(resolveKey(key('\\', { ctrl: true }), context)).toEqual({ type: 'toggle-inspector' });
      expect(resolveKey(key('Delete', { ctrl: true }), context)).toEqual({ type: 'clear-unpinned' });
    }
  });

  it('列表专属贴图和入队，未修饰的数字才速贴', () => {
    expect(resolveKey(key('t', { ctrl: true }), ctx(false))).toEqual({ type: 'pin-to-screen' });
    expect(resolveKey(key('S', { ctrl: true, shift: true }), ctx(false))).toEqual({ type: 'enqueue-stack' });
    for (const mods of [{ ctrl: true }, { shift: true }, { alt: true }, { meta: true }]) {
      expect(resolveKey(key('3', mods), ctx(false))).toEqual({ type: 'none' });
    }
    expect(resolveKey(key('t', { ctrl: true }), ctx(true))).toEqual({ type: 'none' });
    expect(resolveKey(key('s', { ctrl: true, shift: true }), ctx(true))).toEqual({ type: 'none' });
  });

  it('数字键在 shouldPreventDefault 覆盖内', () => {
    expect(shouldPreventDefault({ type: 'paste-index', index: 1 })).toBe(true);
  });
});

describe('shouldPreventDefault', () => {
  it('除 none 外都要拦默认行为', () => {
    const actions: KeyAction[] = [
      { type: 'hide' },
      { type: 'close-organize' },
      { type: 'focus-search' },
      { type: 'merge' },
      { type: 'pin', id: 'a' },
      { type: 'clear-unpinned' },
      { type: 'remove-selected' },
      { type: 'move', delta: 1 },
      { type: 'move', delta: -1, fromSearch: true },
      { type: 'copy' },
      { type: 'paste' },
      { type: 'paste-plain' },
      { type: 'undo' },
      { type: 'toggle-palette' },
      { type: 'toggle-inspector' },
      { type: 'pin-to-screen' },
      { type: 'enqueue-stack' },
    ];
    for (const action of actions) expect(shouldPreventDefault(action)).toBe(true);
    expect(shouldPreventDefault({ type: 'none' })).toBe(false);
  });
});
