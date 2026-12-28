/**
 * 搜索语法提示 —— 纯函数层（零 React、零副作用），供 SearchBar 与单测共用。
 *
 * 为什么单独拆一个文件：解析器（logic/searchQuery）只负责「能不能解析」，
 * 面向用户的文案（速查表、错误翻译）属于展示层，混进解析器会让那边多出一堆
 * 与查询无关的字符串常量，也不方便单测。
 */

/**
 * 搜索框语法速查。每条一行、尽量短，因为它是 title 提示，鼠标悬停时一次性
 * 全部展示；长句会挤成一坨看不清。
 */
export const SEARCH_SYNTAX_HINTS: string[] = [
  '"a b" 短语整体匹配',
  'AND / && 并且',
  'OR / || 或者',
  'NOT / ! 取反',
  '/正则/i 正则匹配',
  're:正则 正则匹配',
  'after:2024-01-01 之后',
  'before:2024-12-31 之前',
  '(a OR b) 括号分组',
];

/** 解析器给出的错误前缀 → 中文说明。未列出的前缀一律原样透出。 */
const ERROR_LABELS: Record<string, string> = {
  'invalid-regex': '正则不合法',
  'invalid-date': '日期不合法',
};

/**
 * 把 parseSearch 的 errors 翻成人话。
 * ★ 只翻译前缀，后半段原文（用户写错的片段）必须留着：提示要告诉用户
 *   「哪里错了」，把 `/[a-` 吞掉就只剩一句无用的「正则不合法」。
 */
export function formatSearchErrors(errors: string[]): string {
  return errors
    .map((error) => {
      const sep = error.indexOf(': ');
      if (sep < 0) return error;
      const label = ERROR_LABELS[error.slice(0, sep)];
      // 未知前缀（如 unclosed-quote）原样保留，宁可露出内部格式，也不要吞掉信息。
      if (!label) return error;
      return label + '：' + error.slice(sep + 2);
    })
    .join('；');
}

/** 布尔运算符必须独立成词，否则 a&&b、ORANGE 这种字面量会被误判。 */
const BOOLEAN_WORD = /\b(AND|OR|NOT)\b/i;

/** 字段前缀（after:/before:/re:）。 */
const FIELD_PREFIX = /\b(after|before|re):/i;

/** ! 只在词首算取反：a!b 这类代码片段太常见，按词首判断可以避免误报。 */
const LEADING_NOT = /(^|\s)!/;

/**
 * 判断输入是否「看起来」用了高级语法，用来决定要不要露出语法速查入口。
 * 故意允许保守（宁可多显示一次）：它只控制一个提示按钮，误判的成本很低，
 * 而用户正卡在语法上时看不到入口的成本很高。
 */
export function looksLikeAdvancedQuery(input: string): boolean {
  const text = input.trim();
  if (text.length === 0) return false;

  // 斜杠成对才算正则；/usr/local/bin 这类路径也会命中，可接受（见函数注释）。
  const slashes = text.split('/').length - 1;
  if (slashes >= 2 && slashes % 2 === 0) return true;

  if (BOOLEAN_WORD.test(text)) return true;
  if (FIELD_PREFIX.test(text)) return true;
  if (text.includes('&&') || text.includes('||')) return true;
  if (text.includes('(') || text.includes(')')) return true;
  if (LEADING_NOT.test(text)) return true;
  return false;
}

export const URL_PREVIEW_LABEL = '允许为新复制的链接联网获取标题';

/** 设置页标题和定位按钮共用同一份静态索引，不读取表单内容或调用历史查询解析器。 */
export const SETTINGS_SECTIONS = {
  hotkeys: {
    id: 'settings-hotkeys', title: '快捷键',
    aliases: ['热键', '开机自启动', '唤起面板', 'Enter 自动粘贴', '贴回', '截图标注', '切换小组件'],
  },
  widget: { id: 'settings-widget', title: '小组件', aliases: ['小组件宽度', '出现位置', '失焦自动隐藏', '当前形态'] },
  appearance: { id: 'settings-appearance', title: '外观', aliases: ['深色', '浅色', '主题', '跟随系统', '毛玻璃'] },
  history: { id: 'settings-history', title: '历史', aliases: ['条数上限', '图片磁盘预算'] },
  privacy: {
    id: 'settings-privacy', title: '记录与隐私',
    aliases: ['排除的应用', '不记录这些来源', 'exe', '链接预览', URL_PREVIEW_LABEL, 'URL', 'HTTP'],
  },
  models: {
    id: 'settings-models', title: 'AI 模型',
    aliases: ['添加模型', '服务地址', '测试', 'API Key', 'OpenAI', 'Anthropic', 'Gemini'],
  },
  actions: { id: 'settings-actions', title: 'AI 自定义动作', aliases: ['AI 助手', '提示词', '添加自定义动作'] },
  ocr: { id: 'settings-ocr', title: '文字识别', aliases: ['OCR', '下载语言包'] },
  merge: { id: 'settings-merge', title: '拼接', aliases: ['拼接分隔符', '换行', '逗号', '空格', 'Ctrl+M'] },
  data: {
    id: 'settings-data', title: '数据',
    aliases: [
      '清空未收藏', '清空全部', '回收站上限', '导出备份', '导出为 zip', '导入备份包', '导出为文本',
      '存储位置', '打开文件夹', '暂停', '幽灵模式', 'Markdown', 'JSON', 'CSV',
    ],
  },
  updates: { id: 'settings-updates', title: '版本与更新', aliases: ['检查更新', '自动更新', '升级', '重启安装'] },
  about: { id: 'settings-about', title: '关于', aliases: ['开源许可', '隐私说明', '问题反馈', '日志', 'MIT'] },
} as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[keyof typeof SETTINGS_SECTIONS];

interface SettingsGroup {
  title: string;
  sections: readonly SettingsSection[];
}

const s = SETTINGS_SECTIONS;
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { title: '常规与快捷键', sections: [s.hotkeys, s.widget] },
  { title: '外观与显示', sections: [s.appearance] },
  { title: '记录与隐私', sections: [s.history, s.privacy] },
  { title: '内容处理', sections: [s.models, s.actions, s.ocr, s.merge] },
  { title: '数据与恢复', sections: [s.data] },
  { title: '更新与帮助', sections: [s.updates, s.about] },
];

/** 命中组名时保留整组，优先列出直接命中标题或别名的区块，方便按 Enter 定位。 */
export function matchSettingsGroups(input: string): readonly SettingsGroup[] {
  const term = input.trim().toLowerCase();
  if (!term) return SETTINGS_GROUPS;
  const matches = (text: string) => text.toLowerCase().includes(term);
  return SETTINGS_GROUPS.flatMap(({ title, sections }) => {
    const hits = new Set([
      ...sections.filter((section) => matches(section.title)),
      ...sections.filter((section) => section.aliases.some(matches)),
      ...(matches(title) ? sections : []),
    ]);
    return hits.size ? [{ title, sections: [...hits] }] : [];
  });
}
