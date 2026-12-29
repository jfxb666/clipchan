import { describe, expect, it } from 'vitest';
import { detectSmartMeta } from './smartDetect';
import {
  TRANSFORM_ACTIONS, applicableTransforms, applyTransform, type TransformId,
} from './transforms';

const plain = 'Clipchan v2.0';
const encoded = 'Q2xpcGNoYW4gdjIuMA==';
const mail = ['inbox+notes', 'example.invalid'].join('@');
const mail2 = ['docs.team', 'docs.example.invalid'].join('@');
const fence = String.fromCharCode(96).repeat(3);

describe('转换目录与执行结果', () => {
  const cases: [TransformId, string, string][] = [
    ['json-pretty', '{"a":[1]}', '{\n  "a": [\n    1\n  ]\n}'],
    ['json-minify', ' [ 1, {"a" : "保 留"} ] ', '[1,{"a":"保 留"}]'],
    ['url-encode', 'a b+中/?#', 'a%20b%2B%E4%B8%AD%2F%3F%23'],
    ['url-decode', 'a%20b%2B%E4%B8%AD%2F%3F%23', 'a b+中/?#'],
    ['base64-encode', plain, encoded],
    ['base64-decode', '  ' + encoded + '\n', plain],
    ['trim-clean', '\n  甲\n \t\n\n\r\n  乙  \n丙  ', '甲\n\n  乙  \n丙'],
    ['remove-empty-lines', '\n 甲 \r\n  \n乙\r\t\n', ' 甲 \n乙'],
    ['dedupe-lines', 'B\r\nA\nB\rA\nb', 'B\nA\nb'],
    ['sort-lines', 'b\nA\r\na\rb', 'A\na\nb\nb'],
    ['join-single-line', ' 甲  乙\r\n\n 丙\r 丁  ', '甲  乙 丙 丁'],
    ['camel-case', 'HTTPServer-v2_name', 'httpServerV2Name'],
    ['snake-case', 'HTTPServer-v2_name', 'http_server_v2_name'],
    ['kebab-case', 'HTTPServer-v2_name', 'http-server-v2-name'],
    ['upper-case', 'Hello 剪贴板', 'HELLO 剪贴板'],
    ['lower-case', 'HEllo 剪贴板', 'hello 剪贴板'],
    ['title-case', 'myHTTPServer-v2_name', 'My Http Server V2 Name'],
    ['extract-urls', '参考 https://example.org/a，另见（http://example.org/b）。', 'https://example.org/a\nhttp://example.org/b'],
    ['extract-emails', '收件 ' + mail + '，抄送 ' + mail2 + '。', mail + '\n' + mail2],
    ['extract-numbers', '温度 -3.14 至 +6，共 02 条，比例 .5，值 1.2e-5', '-3.14\n+6\n02\n.5\n1.2e-5'],
    ['wrap-code-block', 'const n = 2;', fence + '\nconst n = 2;\n' + fence],
    ['wrap-quote', '第一行\r\n\r\n第三行', '> 第一行\n> \n> 第三行'],
    ['wrap-todo', ' 升级 \n\n 验收\r\n', '- [ ] 升级\n- [ ] 验收'],
  ];

  it('目录无重复，每个动作都有覆盖，名称和分组非空', () => {
    const ids = TRANSFORM_ACTIONS.map((action) => action.id);
    expect(ids.length).toBeGreaterThanOrEqual(23);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(cases.map(([id]) => id)));
    for (const action of TRANSFORM_ACTIONS) {
      expect(action.label.trim()).not.toBe('');
      expect(action.group.trim()).not.toBe('');
    }
  });

  it.each(cases)('%s 正确执行且沿用菜单标签', (id, text, output) => {
    const action = TRANSFORM_ACTIONS.find((item) => item.id === id)!;
    expect(applyTransform(id, text)).toEqual({ ok: true, output, label: action.label });
  });
});

describe('转换边界与失败保护', () => {
  it.each([
    ['json-pretty', '  {坏 JSON  '],
    ['json-minify', '[1,]'],
    ['url-decode', '%ZZ'],
    ['url-decode', '%E4%B8'],
    ['url-encode', '\ud800'],
    ['base64-encode', '\udc00'],
    ['base64-decode', '不是编码'],
    ['base64-decode', encoded.slice(0, -1)],
    ['base64-decode', btoa('\xff'.repeat(6))],
    ['extract-urls', '链接缺失 https://'],
    ['extract-emails', '邮箱缺失'],
    ['extract-numbers', '没有数字'],
    ['camel-case', '...'],
    ['wrap-todo', '\t\n'],
  ] as const)('%s 失败返回中文原因与完整原文', (id, text) => {
    const result = applyTransform(id, text);
    expect(result.ok).toBe(false);
    expect(result.output).toBe(text);
    expect(result.label).toBe(TRANSFORM_ACTIONS.find((item) => item.id === id)?.label);
    expect(result.error).toMatch(/\p{Script=Han}/u);
  });

  it('遇到未知动作和极深 JSON 时仍返回结果对象', () => {
    expect(applyTransform('unavailable' as TransformId, plain)).toMatchObject({ ok: false, output: plain });
    const nested = '['.repeat(12000) + ']'.repeat(12000);
    expect(applyTransform('json-minify', nested)).toMatchObject({ ok: true, output: nested });
    expect(applyTransform('json-pretty', nested)).toMatchObject({ ok: false, output: nested });
  });

  it('JSON 格式化完整保留大整数、指数写法、重复键和字符串内转义与空白', () => {
    const original = '{"n":9007199254740993,"n":1.20e100,"x":["a  b, \\"{}\\": []",{},[]]}';
    const pretty = applyTransform('json-pretty', original);
    expect(pretty.ok).toBe(true);
    expect(pretty.output).toContain('\n  "x": [\n    "a  b, \\"{}\\": []",\n    {},\n    []\n  ]');
    expect(applyTransform('json-minify', pretty.output)).toMatchObject({ ok: true, output: original });
  });

  it('中文与标点经 Base64 编码、智能预览和主动解码后与 UTF-8 原文完全一致', () => {
    const text = '剪贴板酱 v2.0 桌面工作台：“复制 + 粘贴”，完成！';
    const result = applyTransform('base64-encode', text);
    const expected = btoa(String.fromCharCode(...new TextEncoder().encode(text)));
    expect(result).toMatchObject({ ok: true, output: expected });
    expect(detectSmartMeta(result.output, 'text').base64).toEqual({ decoded: text });
    expect(applyTransform('base64-decode', result.output)).toMatchObject({ ok: true, output: text });
  });

  it('中文、补充平面、长文本和开头的 BOM 经完整编码解码无损往返', () => {
    for (const value of ['你好剪贴板', '你', '\ufeff首行\n𠀀', '你好剪贴板𠀀'.repeat(16000)]) {
      const encodedText = applyTransform('base64-encode', value);
      expect(encodedText.ok).toBe(true);
      const decoded = applyTransform('base64-decode', encodedText.output);
      expect(decoded.ok).toBe(true);
      expect(decoded.output).toBe(value);
    }
  });

  it('提取链接时保留内部括号，去掉外围括号，跳过非法主机', () => {
    const url = 'https://example.org/a(b)?x=1&x=2';
    const text = '链接 (' + url + '), https://example.org:99999 结束。';
    expect(applyTransform('extract-urls', text).output).toBe(url);
  });

  it('提取保留顺序和重复项，去重可以单独执行', () => {
    expect(applyTransform('extract-numbers', '1,3,1').output).toBe('1\n3\n1');
    expect(applyTransform('extract-emails', [mail, mail].join(' ')).output).toBe(mail + '\n' + mail);
  });

  it('已有代码围栏时使用更长围栏，并保留原有尾换行', () => {
    const input = fence + '\n示例\n' + fence + '\n';
    const outer = fence + String.fromCharCode(96);
    expect(applyTransform('wrap-code-block', input).output).toBe(outer + '\n' + input + outer);
  });
});

describe('按内容推荐动作', () => {
  const ids = (text: string) => applicableTransforms(text).map((item) => item.id);

  it('命中 JSON 时，美化和压缩排在其他动作之前', () => {
    const text = '{"标题":"剪贴板酱","版本":2}';
    const meta = detectSmartMeta(text, 'code');
    expect(meta.json?.rootType).toBe('object');
    const ranked = applicableTransforms(text, meta).map((action) => action.id);
    expect(ranked.slice(0, 2)).toEqual(['json-pretty', 'json-minify']);
  });

  it('命中带编码参数的 URL 时，编解码排在前两位，链接提取优先于数字提取', () => {
    const text = 'https://example.org/docs?page=2&q=' + encodeURIComponent('桌面工作台');
    const meta = detectSmartMeta(text, 'link');
    expect(meta.url?.params).toContainEqual({ key: 'q', value: '桌面工作台' });
    const ranked = applicableTransforms(text, meta).map((action) => action.id);
    expect(ranked.slice(0, 2)).toEqual(['url-encode', 'url-decode']);
    expect(ranked).toContain('extract-urls');
    expect(ranked.indexOf('extract-urls')).toBeLessThan(ranked.indexOf('extract-numbers'));
  });

  it('命中 Base64 时，解码优先于通用文本清理和命名转换', () => {
    const text = applyTransform('base64-encode', '剪贴板酱：桌面工作台。').output;
    const meta = detectSmartMeta(text, 'text');
    expect(meta.base64?.decoded).toBe('剪贴板酱：桌面工作台。');
    const ranked = applicableTransforms(text, meta).map((action) => action.id);
    expect(ranked).toContain('base64-decode');
    expect(ranked.indexOf('base64-decode')).toBeLessThan(ranked.indexOf('trim-clean'));
    expect(ranked.indexOf('base64-decode')).toBeLessThan(ranked.indexOf('camel-case'));
  });

  it('无正文不推荐，单行普通文本不推荐解码、JSON 或多行操作', () => {
    expect(ids('')).toEqual([]);
    expect(ids('剪贴板')).toContain('base64-encode');
    for (const id of ['base64-decode', 'json-pretty', 'url-decode', 'sort-lines', 'extract-urls']) {
      expect(ids('剪贴板')).not.toContain(id);
    }
  });

  it('命中 JSON、Base64、URL 编码或多行内容时给出对应操作，复用元数据结果一致', () => {
    const input = '[\n1,2\n]';
    const meta = detectSmartMeta(input, 'code');
    expect(applicableTransforms(input, meta)).toEqual(applicableTransforms(input));
    expect(ids(input)).toEqual(expect.arrayContaining(['sort-lines', 'json-pretty', 'json-minify', 'extract-numbers']));
    expect(ids(encoded)).toContain('base64-decode');
    expect(ids('%E4%B8%AD')).toContain('url-decode');
    expect(ids('%2F%ZZ')).not.toContain('url-decode');
    expect(ids('网址 https://example.org')).toContain('extract-urls');
    expect(ids(mail)).toContain('extract-emails');
  });
});
