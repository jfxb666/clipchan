import { describe, expect, it } from 'vitest';
import { resolveKey, shouldPreventDefault, type KeyAction, type KeyContext } from './keymap';

const ctx = (
  inSearch = false,
  selectedIds: string[] = [],
  extra: Partial<KeyContext> = {},
): KeyContext => ({
  inSearch,
  selectedIds,
  overlayOpen: false,
  organizeOpen: false,
  ...extra,
});

const key = (
  value: string,
  mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {},
) => ({
  key: value,
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
});

describe('resolveKey priority and guards', () => {
  it('handles Escape in overlay, organize view, and panel order', () => {
    expect(resolveKey(key('Escape'), ctx())).toEqual({ type: 'hide' });
    expect(resolveKey(key('Escape'), ctx(false, [], { organizeOpen: true }))).toEqual({
      type: 'close-organize',
    });
    expect(resolveKey(key('Escape'), ctx(false, [], { overlayOpen: true }))).toEqual({ type: 'none' });
    expect(resolveKey(key('Escape'), ctx(false, [], { overlayOpen: true, organizeOpen: true }))).toEqual({
      type: 'none',
    });
  });

  it('IME composition always wins', () => {
    expect(resolveKey({ ...key('Enter'), isComposing: true }, ctx())).toEqual({ type: 'none' });
    expect(resolveKey({ ...key('Delete'), keyCode: 229 }, ctx())).toEqual({ type: 'none' });
    expect(resolveKey({ ...key('ArrowDown'), isComposing: true }, ctx(true))).toEqual({ type: 'none' });
  });

  it('blocks every non-Escape action while an overlay is open', () => {
    const overlay = ctx(false, ['item'], { overlayOpen: true });
    for (const event of [
      key('f', { ctrl: true }),
      key('m', { ctrl: true }),
      key('d', { ctrl: true }),
      key('Delete'),
      key('Delete', { ctrl: true }),
      key('z', { ctrl: true }),
      key('c', { ctrl: true }),
      key('ArrowDown'),
      key('Enter'),
      key('v', { ctrl: true, shift: true }),
      key('1'),
    ]) {
      expect(resolveKey(event, overlay)).toEqual({ type: 'none' });
    }
  });

  it('blocks shortcuts outside the list view and in editable controls', () => {
    const outsideList = ctx(false, ['item'], { inList: false });
    for (const event of [key('2'), key('Enter'), key('Delete'), key('Delete', { ctrl: true }), key('m', { ctrl: true })]) {
      expect(resolveKey(event, outsideList)).toEqual({ type: 'none' });
    }

    const editable = ctx(false, ['item'], { inEditable: true });
    for (const event of [
      key('1'),
      key('Enter'),
      key('Delete'),
      key('Delete', { ctrl: true }),
      key('m', { ctrl: true }),
      key('d', { ctrl: true }),
      key('z', { ctrl: true }),
      key('c', { ctrl: true }),
      key('v', { ctrl: true, shift: true }),
      key('ArrowUp'),
      key('ArrowDown'),
    ]) {
      expect(resolveKey(event, editable)).toEqual({ type: 'none' });
    }
    expect(resolveKey(key('Enter'), ctx(false, ['item'], { inInteractiveControl: true }))).toEqual({
      type: 'none',
    });
  });

  it('allows only vertical movement from the search field', () => {
    expect(resolveKey(key('ArrowDown'), ctx(true))).toEqual({ type: 'move', delta: 1, fromSearch: true });
    expect(resolveKey(key('ArrowUp'), ctx(true))).toEqual({ type: 'move', delta: -1, fromSearch: true });
    for (const event of [
      key('Delete'),
      key('Delete', { ctrl: true }),
      key('Enter'),
      key('m', { ctrl: true }),
      key('d', { ctrl: true }),
      key('z', { ctrl: true }),
      key('c', { ctrl: true }),
      key('v', { ctrl: true, shift: true }),
      key('1'),
    ]) {
      expect(resolveKey(event, ctx(true, ['item']))).toEqual({ type: 'none' });
    }
  });

  it('supports normal list shortcuts', () => {
    const list = ctx(false, ['item']);
    expect(resolveKey(key('f', { ctrl: true }), list)).toEqual({ type: 'focus-search' });
    expect(resolveKey(key('m', { ctrl: true }), list)).toEqual({ type: 'merge' });
    expect(resolveKey(key('d', { ctrl: true }), list)).toEqual({ type: 'pin', id: 'item' });
    expect(resolveKey(key('Delete'), list)).toEqual({ type: 'remove-selected' });
    expect(resolveKey(key('Delete', { ctrl: true }), list)).toEqual({ type: 'clear-unpinned' });
    expect(resolveKey(key('z', { ctrl: true }), list)).toEqual({ type: 'undo' });
    expect(resolveKey(key('c', { ctrl: true }), list)).toEqual({ type: 'copy' });
    expect(resolveKey(key('ArrowDown'), list)).toEqual({ type: 'move', delta: 1 });
    expect(resolveKey(key('ArrowUp'), list)).toEqual({ type: 'move', delta: -1 });
    expect(resolveKey(key('Enter'), list)).toEqual({ type: 'paste' });
    expect(resolveKey(key('v', { ctrl: true, shift: true }), list)).toEqual({ type: 'paste-plain' });
    expect(resolveKey(key('Enter', { ctrl: true, shift: true }), list)).toEqual({ type: 'paste-plain' });
    expect(resolveKey(key('9'), list)).toEqual({ type: 'paste-index', index: 9 });
  });

  it('does not submit stale search results', () => {
    const loading = ctx(false, ['item'], { searchReady: false });
    expect(resolveKey(key('Enter'), loading)).toEqual({ type: 'none' });
    expect(resolveKey(key('v', { ctrl: true, shift: true }), loading)).toEqual({ type: 'none' });
    expect(resolveKey(key('Enter', { ctrl: true, shift: true }), loading)).toEqual({ type: 'none' });
    expect(resolveKey(key('1'), loading)).toEqual({ type: 'none' });
    expect(resolveKey(key('Delete'), loading)).toEqual({ type: 'remove-selected' });
  });
});

describe('Space preview', () => {
  const list = ctx(false, ['selected'], { previewId: 'selected' });

  it('opens the supplied candidate and prevents scrolling only on a valid press', () => {
    const action = resolveKey({ key: ' ' }, list);
    expect(action).toEqual({ type: 'preview', id: 'selected' });
    expect(shouldPreventDefault(action)).toBe(true);
    expect(resolveKey({ ...key(' '), repeat: false }, { ...list, inList: true, searchReady: true })).toEqual(action);
  });

  it.each([
    key(' ', { ctrl: true }),
    key(' ', { meta: true }),
    key(' ', { alt: true }),
    key(' ', { shift: true }),
    { key: ' ', repeat: true },
    { key: ' ', isComposing: true },
    { key: ' ', keyCode: 229 },
    { key: 'Space' },
    { key: 'Spacebar' },
  ])('leaves the native key event alone for %o', (event) => {
    const action = resolveKey(event, list);
    expect(action).toEqual({ type: 'none' });
    expect(shouldPreventDefault(action)).toBe(false);
  });

  it.each([
    { overlayOpen: true },
    { organizeOpen: true },
    { inList: false },
    { inSearch: true },
    { inEditable: true },
    { inInteractiveControl: true },
    { searchReady: false },
    { previewId: null },
    { previewId: '' },
  ])('does not consume Space in context %o', (overrides) => {
    const action = resolveKey(key(' '), { ...list, ...overrides });
    expect(action).toEqual({ type: 'none' });
    expect(shouldPreventDefault(action)).toBe(false);
  });

  it('does not infer a candidate from selectedIds for legacy callers', () => {
    expect(resolveKey(key(' '), ctx(false, ['selected']))).toEqual({ type: 'none' });
  });
});

describe('shouldPreventDefault', () => {
  it('prevents every handled action and allows none', () => {
    const actions: KeyAction[] = [
      { type: 'hide' },
      { type: 'close-organize' },
      { type: 'focus-search' },
      { type: 'merge' },
      { type: 'pin', id: 'a' },
      { type: 'clear-unpinned' },
      { type: 'remove-selected' },
      { type: 'move', delta: 1 },
      { type: 'copy' },
      { type: 'preview', id: 'a' },
      { type: 'paste' },
      { type: 'paste-plain' },
      { type: 'paste-index', index: 1 },
      { type: 'undo' },
    ];
    for (const action of actions) expect(shouldPreventDefault(action)).toBe(true);
    expect(shouldPreventDefault({ type: 'none' })).toBe(false);
  });
});
