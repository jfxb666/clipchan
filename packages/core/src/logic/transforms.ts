import {
  decodeBase64Text, detectSmartMeta, encodeBase64Text, parseHttpUrl, type SmartMeta,
} from './smartDetect';

/** 展示顺序与动作 id 只有一份定义，标签用于菜单与执行结果。 */
export const TRANSFORM_ACTIONS = [
  { id: 'json-pretty', label: '美化 JSON', group: '格式与编码' },
  { id: 'json-minify', label: '压缩 JSON', group: '格式与编码' },
  { id: 'url-encode', label: 'URL 编码', group: '格式与编码' },
  { id: 'url-decode', label: 'URL 解码', group: '格式与编码' },
  { id: 'base64-encode', label: 'Base64 编码', group: '格式与编码' },
  { id: 'base64-decode', label: 'Base64 解码', group: '格式与编码' },
  { id: 'trim-clean', label: '清理首尾空白与连续空行', group: '行与空白' },
  { id: 'remove-empty-lines', label: '删除空行', group: '行与空白' },
  { id: 'dedupe-lines', label: '按行去重', group: '行与空白' },
  { id: 'sort-lines', label: '按行排序', group: '行与空白' },
  { id: 'join-single-line', label: '合并为一行', group: '行与空白' },
  { id: 'camel-case', label: '小驼峰 camelCase', group: '命名风格' },
  { id: 'snake-case', label: '下划线 snake_case', group: '命名风格' },
  { id: 'kebab-case', label: '短横线 kebab-case', group: '命名风格' },
  { id: 'upper-case', label: '全部大写', group: '命名风格' },
  { id: 'lower-case', label: '全部小写', group: '命名风格' },
  { id: 'title-case', label: '单词首字母大写', group: '命名风格' },
  { id: 'extract-urls', label: '提取链接', group: '信息提取' },
  { id: 'extract-emails', label: '提取邮箱', group: '信息提取' },
  { id: 'extract-numbers', label: '提取数字', group: '信息提取' },
  { id: 'wrap-code-block', label: '包裹为代码块', group: 'Markdown' },
  { id: 'wrap-quote', label: '转为引用', group: 'Markdown' },
  { id: 'wrap-todo', label: '转为待办清单', group: 'Markdown' },
] as const;

export type TransformAction = typeof TRANSFORM_ACTIONS[number];
export type TransformId = TransformAction['id'];

export type TransformResult =
  | { ok: true; output: string; label: string; error?: never }
  | { ok: false; output: string; label: string; error: string };

const LINE_BREAK = /\r\n?|\n/;

function nameWords(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function capitalize(word: string): string {
  return word.replace(/^./u, (first) => first.toUpperCase());
}

function cleanLines(text: string): string {
  const result: string[] = [];
  for (const line of text.trim().split(LINE_BREAK)) {
    if (line.trim()) result.push(line);
    else if (result.at(-1) !== '') result.push('');
  }
  return result.join('\n');
}

/** 用解析器验证语法，只改字符串外的空白，避免重新序列化改写大整数或合并重复键。 */
function formatJson(text: string, pretty: boolean): string {
  JSON.parse(text);
  const compact = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (part) => part[0] === '"' ? part : '');
  if (!pretty) return compact;
  let depth = 0;
  let padding = 0;
  function newline(): string {
    // 深层数组展开时缩进量呈平方增长，限制额外分配，超限由 applyTransform 返回原文。
    padding += 1 + 2 * depth;
    if (padding > 4 * 1024 * 1024) throw new RangeError('JSON 缩进过长');
    return '\n' + '  '.repeat(depth);
  }
  return compact.replace(/"(?:[^"\\]|\\.)*"|\{\}|\[\]|[{}[\],:]/g, (part) => {
    switch (part) {
      case '{':
      case '[':
        depth++;
        return part + newline();
      case '}':
      case ']':
        depth--;
        return newline() + part;
      case ',':
        return ',' + newline();
      case ':':
        return ': ';
      default:
        return part;
    }
  });
}

function codeBlock(text: string): string {
  // 围栏比正文中最长的连续反引号多一位，嵌套的代码块不会提前闭合。
  let width = 3;
  for (const match of text.matchAll(/\x60+/g)) width = Math.max(width, match[0].length + 1);
  const fence = String.fromCharCode(96).repeat(width);
  return fence + '\n' + text + (text.endsWith('\n') ? '' : '\n') + fence;
}

/** 只修剪句尾标点和外层括号，保留链接自身的括号、编码与参数顺序。 */
function trimLink(raw: string): string {
  let end = raw.length;
  let unmatched = 0;
  for (const char of raw) {
    if (char === '(') unmatched--;
    if (char === ')') unmatched++;
  }
  while (end > 0) {
    const char = raw[end - 1]!;
    if (char === ')' && unmatched > 0) unmatched--;
    else if (!'.,;:!?'.includes(char)) break;
    end--;
  }
  return raw.slice(0, end);
}

type ExtractionId = Extract<TransformAction, { group: '信息提取' }>['id'];

/** 菜单只取第一项，执行时才遍历完整结果。 */
function* extract(id: ExtractionId, text: string): Generator<string> {
  if (id === 'extract-urls') {
    for (const match of text.matchAll(/https?:\/\/[^\s<>"'“”‘’，。！？、；：（）【】]+/gi)) {
      const url = trimLink(match[0]);
      if (parseHttpUrl(url)) yield url;
    }
    return;
  }
  const pattern = id === 'extract-emails'
    ? /(?<![\w.%+-])[\w%+-]+(?:\.[\w%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?![\w-])/gi
    : /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/gi;
  for (const match of text.matchAll(pattern)) yield match[0];
}

/** 只推荐和内容相关的动作。可传入当前全文的识别结果以复用检查器的分析。 */
export function applicableTransforms(text: string, meta?: SmartMeta): TransformAction[] {
  if (!text) return [];
  const info = meta ?? detectSmartMeta(text, 'text');
  return TRANSFORM_ACTIONS.filter(({ id }) => {
    switch (id) {
      case 'json-pretty':
      case 'json-minify':
        return !!info.json;
      case 'base64-decode':
        return !!info.base64;
      case 'url-decode':
        if (!text.includes('%')) return false;
        try {
          decodeURIComponent(text);
          return true;
        } catch {
          return false;
        }
      case 'remove-empty-lines':
      case 'dedupe-lines':
      case 'sort-lines':
      case 'join-single-line':
        return info.stats.lines > 1;
      case 'extract-urls':
      case 'extract-emails':
      case 'extract-numbers':
        return !extract(id, text).next().done;
      default:
        return true;
    }
  });
}

function transform(id: TransformId, text: string): string | undefined {
  switch (id) {
    case 'json-pretty':
    case 'json-minify':
      return formatJson(text, id === 'json-pretty');
    case 'url-encode':
      return encodeURIComponent(text);
    case 'url-decode':
      return decodeURIComponent(text);
    case 'base64-encode':
      // TextEncoder 会静默替换孤立代理码元，拒绝这种不可逆转换。
      return /[\ud800-\udfff]/u.test(text) ? undefined : encodeBase64Text(text);
    case 'base64-decode':
      return decodeBase64Text(text);
    case 'trim-clean':
      return cleanLines(text);
    case 'remove-empty-lines':
      return text.split(LINE_BREAK).filter((line) => line.trim()).join('\n');
    case 'dedupe-lines':
      return [...new Set(text.split(LINE_BREAK))].join('\n');
    case 'sort-lines':
      return text.split(LINE_BREAK).sort().join('\n');
    case 'join-single-line':
      return text.split(LINE_BREAK).map((line) => line.trim()).filter(Boolean).join(' ');
    case 'upper-case':
      return text.toUpperCase();
    case 'lower-case':
      return text.toLowerCase();
    case 'camel-case':
    case 'snake-case':
    case 'kebab-case':
    case 'title-case': {
      const words = nameWords(text);
      if (!words.length) return;
      if (id === 'camel-case') return words[0] + words.slice(1).map(capitalize).join('');
      if (id === 'title-case') return words.map(capitalize).join(' ');
      return words.join(id === 'snake-case' ? '_' : '-');
    }
    case 'extract-urls':
    case 'extract-emails':
    case 'extract-numbers':
      return [...extract(id, text)].join('\n') || undefined;
    case 'wrap-code-block':
      return codeBlock(text);
    case 'wrap-quote':
      return text.split(LINE_BREAK).map((line) => '> ' + line).join('\n');
    case 'wrap-todo':
      return text.split(LINE_BREAK).filter((line) => line.trim()).map((line) => '- [ ] ' + line.trim()).join('\n')
        || undefined;
  }
}

const ERRORS: Partial<Record<TransformId, string>> = {
  'json-pretty': 'JSON 格式无效或展开后的缩进过长',
  'json-minify': 'JSON 格式无效',
  'url-decode': 'URL 百分号编码无效',
  'url-encode': '原文包含不完整的 Unicode 字符',
  'base64-encode': '原文包含不完整的 Unicode 字符',
  'base64-decode': 'Base64 格式无效或内容不是 UTF-8 文本',
  'extract-urls': '未找到有效的 HTTP 或 HTTPS 链接',
  'extract-emails': '未找到邮箱地址',
  'extract-numbers': '未找到数字',
  'wrap-todo': '没有可转为待办的非空行',
};

/** 失败总是带回原文，调用方只在 ok 时允许覆盖或粘贴。 */
export function applyTransform(id: TransformId, text: string): TransformResult {
  const action = TRANSFORM_ACTIONS.find((item) => item.id === id);
  if (!action) return { ok: false, label: '未知转换', output: text, error: '不支持此转换' };
  const label = action.label;
  try {
    const output = transform(id, text);
    if (output !== undefined) return { ok: true, output, label };
  } catch {
    // 不把解析器错误（可能包含原文）带到界面或日志。
  }
  return { ok: false, output: text, label, error: ERRORS[id] ?? '没有可转换的文字或数字' };
}
