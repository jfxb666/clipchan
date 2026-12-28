import { describe, expect, it } from 'vitest';
import {
  SEARCH_SYNTAX_HINTS,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  formatSearchErrors,
  looksLikeAdvancedQuery,
  matchSettingsGroups,
} from './searchHints';

describe('SEARCH_SYNTAX_HINTS（语法速查表）', () => {
  it('非空', () => {
    expect(SEARCH_SYNTAX_HINTS.length).toBeGreaterThan(0);
  });

  it('每条都不含换行且不为空串', () => {
    for (const hint of SEARCH_SYNTAX_HINTS) {
      expect(hint.length).toBeGreaterThan(0);
      expect(hint).not.toContain('\n');
      expect(hint).not.toContain('\r');
    }
  });

  it('覆盖短语、布尔、正则、时间与括号', () => {
    const joined = SEARCH_SYNTAX_HINTS.join('\n');
    for (const keyword of ['"a b"', 'AND', '&&', 'OR', '||', 'NOT', '!', '/', 're:', 'after:', 'before:', '(', ')']) {
      expect(joined).toContain(keyword);
    }
  });
});

describe('设置分组与本地定位', () => {
  const hits = (query: string) => matchSettingsGroups(query).flatMap((group) => group.sections);

  it('六组覆盖十二个唯一锚点，每个标题只出现一次', () => {
    expect(SETTINGS_GROUPS.map((group) => group.title)).toEqual([
      '常规与快捷键', '外观与显示', '记录与隐私', '内容处理', '数据与恢复', '更新与帮助',
    ]);
    expect(SETTINGS_GROUPS.map((group) => group.sections.map((s) => s.title))).toEqual([
      ['快捷键', '小组件'], ['外观'], ['历史', '记录与隐私'],
      ['AI 模型', 'AI 自定义动作', '文字识别', '拼接'], ['数据'], ['版本与更新', '关于'],
    ]);
    const sections = hits('');
    expect(sections).toHaveLength(12);
    expect(new Set(sections.map((s) => s.id)).size).toBe(12);
    expect(sections).toEqual(Object.values(SETTINGS_SECTIONS));
    for (const section of sections) {
      expect(section.id).toMatch(/^settings-[a-z-]+$/);
      expect(hits(section.title)[0]).toBe(section);
    }
  });

  it.each([
    [' 热键 ', '快捷键'], ['开机', '快捷键'], ['自动粘贴', '快捷键'], ['失焦', '小组件'],
    ['主题', '外观'], ['深色', '外观'], ['预算', '历史'], ['排除的应用', '记录与隐私'],
    ['联网', '记录与隐私'], ['链接', '记录与隐私'], ['uRl', '记录与隐私'],
    ['模型', 'AI 模型'], ['助手', 'AI 自定义动作'], ['  oCr  ', '文字识别'],
    ['语言包', '文字识别'], ['分隔符', '拼接'], ['备份', '数据'], ['回收站', '数据'],
    ['导出', '数据'], ['暂停', '数据'], ['幽灵', '数据'], ['版本', '版本与更新'], ['隐私说明', '关于'],
    ['开机自启动', '快捷键'], ['失焦自动隐藏', '小组件'], ['下载语言包', '文字识别'],
    ['清空未收藏', '数据'], ['回收站上限', '数据'], ['允许为新复制的链接联网获取标题', '记录与隐私'],
  ])('搜索「%s」直接定位到「%s」', (term, title) => {
    expect(hits(term).map((section) => section.title)).toEqual([title]);
  });

  it('组名匹配整组，直接命中的区块排在同组首位', () => {
    expect(hits('内容处理').map((s) => s.title)).toEqual(['AI 模型', 'AI 自定义动作', '文字识别', '拼接']);
    expect(hits('隐私').map((s) => s.title)).toEqual(['记录与隐私', '历史', '关于']);
    expect(hits('ai')).toEqual(hits('AI'));
  });

  it('无命中为空，不解释高级语法，清除或只有空白时恢复六组', () => {
    expect(matchSettingsGroups('没有这样的设置')).toEqual([]);
    expect(matchSettingsGroups('模型 OR 主题')).toEqual([]);
    expect(matchSettingsGroups('/.*/')).toEqual([]);
    expect(matchSettingsGroups('')).toEqual(SETTINGS_GROUPS);
    expect(matchSettingsGroups('  \t ')).toEqual(SETTINGS_GROUPS);
  });
});

describe('formatSearchErrors（错误翻译）', () => {
  it('没有错误时返回空串', () => {
    expect(formatSearchErrors([])).toBe('');
  });

  it('invalid-regex 翻成中文并保留原始片段', () => {
    const text = formatSearchErrors(['invalid-regex: /[a-']);
    expect(text).toContain('正则不合法');
    expect(text).toContain('/[a-');
  });

  it('invalid-date 翻成中文并保留原始片段', () => {
    const text = formatSearchErrors(['invalid-date: 2024-13-45']);
    expect(text).toContain('日期不合法');
    expect(text).toContain('2024-13-45');
  });

  it('多条错误用「；」连接', () => {
    const text = formatSearchErrors(['invalid-regex: /[a-', 'invalid-date: 2024-13-45']);
    expect(text).toBe('正则不合法：/[a-；日期不合法：2024-13-45');
  });

  it('未知前缀原样保留', () => {
    expect(formatSearchErrors(['unclosed-quote: hello'])).toBe('unclosed-quote: hello');
  });

  it('没有冒号分隔的错误整条原样保留', () => {
    expect(formatSearchErrors(['weird'])).toBe('weird');
  });

  it('未知前缀与已知前缀混排时逐条处理', () => {
    const text = formatSearchErrors(['unclosed-quote: hi', 'invalid-regex: a[']);
    expect(text).toBe('unclosed-quote: hi；正则不合法：a[');
  });
});

describe('looksLikeAdvancedQuery（是否像高级查询）', () => {
  it('普通中文与单词返回 false', () => {
    expect(looksLikeAdvancedQuery('hello')).toBe(false);
    expect(looksLikeAdvancedQuery('中文')).toBe(false);
    expect(looksLikeAdvancedQuery('')).toBe(false);
    expect(looksLikeAdvancedQuery('   ')).toBe(false);
    expect(looksLikeAdvancedQuery('ORANGE')).toBe(false);
    expect(looksLikeAdvancedQuery('a!b')).toBe(false);
  });

  it('正则、布尔、取反、字段前缀、括号返回 true', () => {
    expect(looksLikeAdvancedQuery('/ab/')).toBe(true);
    expect(looksLikeAdvancedQuery('a AND b')).toBe(true);
    expect(looksLikeAdvancedQuery('a and b')).toBe(true);
    expect(looksLikeAdvancedQuery('!foo')).toBe(true);
    expect(looksLikeAdvancedQuery('after:2024-01-01')).toBe(true);
    expect(looksLikeAdvancedQuery('before:2024-12-31')).toBe(true);
    expect(looksLikeAdvancedQuery('re:ab')).toBe(true);
    expect(looksLikeAdvancedQuery('(a or b)')).toBe(true);
  });

  it('符号运算符返回 true', () => {
    expect(looksLikeAdvancedQuery('a && b')).toBe(true);
    expect(looksLikeAdvancedQuery('a || b')).toBe(true);
  });
});
