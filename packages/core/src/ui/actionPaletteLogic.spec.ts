import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionPalette } from './ActionPalette';
import {
  filterPaletteActions,
  groupPaletteActions,
  highlightPaletteLabel,
  nextActiveIndex,
  paletteKey,
  paletteSelection,
  shortcutKeys,
  type PaletteAction,
} from './actionPaletteLogic';

const actions: PaletteAction[] = [
  { id: 'plain', label: '纯文本粘贴', category: '剪贴板', shortcut: 'Ctrl+Shift+Enter', keywords: ['plain', 'paste'] },
  { id: 'format', label: '格式化 JSON', category: '转换', subtitle: '美化并缩进', keywords: 'pretty' },
  { id: 'paste', label: '粘贴原文', category: '剪贴板', shortcut: 'Enter', disabled: true },
  { id: 'json', label: 'JSON 压缩', category: '转换', shortcut: 'Ctrl+J' },
  { id: 'remove', label: '清空', category: '历史', danger: true },
];

function ids(query: string) {
  return filterPaletteActions(actions, query).map((entry) => entry.id);
}

describe('命令搜索', () => {
  it('空查询保留原始顺序，包括禁用项和危险项，不改变输入数组', () => {
    const result = filterPaletteActions(actions, ' \t ');
    expect(result).toEqual(actions);
    expect(result).not.toBe(actions);
    expect(ids('粘贴')).toEqual(['paste', 'plain']);
    expect(actions[0]?.id).toBe('plain');
  });

  it('大小写、全角、类别、关键词、快捷键和副标题均可命中', () => {
    expect(ids('jSoN')).toEqual(['json', 'format']);
    expect(ids('ＪＳＯＮ')).toEqual(['json', 'format']);
    expect(ids('转换')).toEqual(['format', 'json']);
    expect(ids('PaStE')).toEqual(['plain']);
    expect(ids('PRETTY')).toEqual(['format']);
    expect(ids('  ctrl+j  ')).toEqual(['json']);
    expect(ids('缩进')).toEqual(['format']);
    expect(ids('不存在')).toEqual([]);
  });

  it('跨字段分词取交集，支持不连续的中文和英文匹配', () => {
    expect(ids('转换   JSON\n缩进')).toEqual(['format']);
    expect(ids('历史 json')).toEqual([]);
    expect(ids('纯粘')).toEqual(['plain']);
    expect(ids('cse')).toEqual(['plain']);
    expect(ids('Ctrl + J')).toEqual(['json']);
  });

  it('完全命中、前缀、包含、子序列按顺序排列，同分稳定', () => {
    const list = ['xaxb', 'xAB', 'Abc', 'abcde', 'AB'].map((label) => ({ id: label, label, category: '测试' }));
    expect(filterPaletteActions(list, 'ab').map((a) => a.id)).toEqual(['AB', 'Abc', 'abcde', 'xAB', 'xaxb']);
  });

  it('高亮保留大小写、组合符号和原始文本，字段外命中时不标错字符', () => {
    expect(highlightPaletteLabel('Json View', 'jv')).toEqual([
      { text: 'J', hit: true }, { text: 'son ', hit: false },
      { text: 'V', hit: true }, { text: 'iew', hit: false },
    ]);
    expect(highlightPaletteLabel('📎ＡＢ文件', 'ab')[1]).toEqual({ text: 'ＡＢ', hit: true });
    expect(highlightPaletteLabel('e\u0301编辑', '编')).toEqual([
      { text: 'e\u0301', hit: false }, { text: '编', hit: true }, { text: '辑', hit: false },
    ]);
    expect(highlightPaletteLabel('粘贴', '粘图')).toEqual([{ text: '粘贴', hit: false }]);
    expect(highlightPaletteLabel('<复制>', '复制').map((x) => x.text).join('')).toBe('<复制>');
  });

  it('键帽保留单键与末尾加号', () => {
    expect(shortcutKeys(' Ctrl + Shift + Enter ')).toEqual(['Ctrl', 'Shift', 'Enter']);
    expect(shortcutKeys('Ctrl++')).toEqual(['Ctrl', '+']);
    expect(shortcutKeys('Enter')).toEqual(['Enter']);
    expect(shortcutKeys()).toEqual([]);
  });
});

describe('命令导航', () => {
  it('上下循环并涵盖无选择、跨多圈、空列表和单条', () => {
    expect(nextActiveIndex(0, -1, 3)).toBe(2);
    expect(nextActiveIndex(2, 1, 3)).toBe(0);
    expect(nextActiveIndex(-1, 1, 3)).toBe(0);
    expect(nextActiveIndex(-1, -1, 3)).toBe(2);
    expect(nextActiveIndex(1, -8, 3)).toBe(2);
    expect(nextActiveIndex(1, 7, 3)).toBe(2);
    expect(nextActiveIndex(0, 1, 0)).toBe(-1);
    expect(nextActiveIndex(0, -1, 1)).toBe(0);
  });

  it('分类与组内排序稳定，方向键遵循显示顺序并跳过禁用项', () => {
    const groups = groupPaletteActions(actions);
    expect(groups.map((g) => g.category)).toEqual(['剪贴板', '转换', '历史']);
    const rows = groups.flatMap((group) => group.entries);
    expect(rows.map((r) => r.id)).toEqual(['plain', 'paste', 'format', 'json', 'remove']);
    expect(paletteSelection(rows, 'plain', 1)?.id).toBe('format');
    expect(paletteSelection(rows, 'plain', -1)?.id).toBe('remove');
    expect(paletteSelection(rows, 'remove', 1)?.id).toBe('plain');
    expect(paletteSelection(rows, 'paste')?.id).toBe('plain');
    expect(paletteSelection(rows, 'missing')?.id).toBe('plain');
  });

  it('无可执行项返回 null，有禁用首项时默认选中首个可用项', () => {
    expect(paletteSelection([], null)).toBeNull();
    expect(paletteSelection(actions.filter((entry) => entry.disabled), null)).toBeNull();
    expect(paletteSelection(filterPaletteActions(actions, '粘贴'), null)?.id).toBe('plain');
  });

  it('中文选词、普通输入及删除不触发动作', () => {
    expect(paletteKey({ key: 'Enter', isComposing: true })).toBe('none');
    expect(paletteKey({ key: 'Escape', keyCode: 229 })).toBe('none');
    expect(paletteKey({ key: 'Delete' })).toBe('none');
    expect(paletteKey({ key: 'k' })).toBe('none');
    expect(paletteKey({ key: 'K', ctrlKey: true })).toBe('close');
    expect(paletteKey({ key: 'Tab' })).toBe('cycleFocus');
    expect(paletteKey({ key: 'Escape' })).toBe('close');
    expect(paletteKey({ key: 'Enter' })).toBe('execute');
    expect(paletteKey({ key: 'ArrowDown' })).toBe('next');
    expect(paletteKey({ key: 'ArrowUp' })).toBe('previous');
  });
});

describe('命令面板静态输出', () => {
  const render = (items: PaletteAction[], open = true) => renderToStaticMarkup(
    createElement(ActionPalette, { open, actions: items, onClose() {}, onExecute() {} }),
  );

  it('关闭时不渲染，空结果与全禁用时无活动项', () => {
    expect(render(actions, false)).toBe('');
    expect(render([])).toContain('没有匹配的命令');
    expect(render(actions.filter((item) => item.disabled))).not.toContain('aria-activedescendant=');
  });

  it('仅一个默认选项处于活动状态，危险项和禁用项清晰可辨', () => {
    const html = render(actions);
    expect(html.match(/role="group"/g)).toHaveLength(3);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('text-danger-ink');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('>Ctrl</kbd>');
  });
});
