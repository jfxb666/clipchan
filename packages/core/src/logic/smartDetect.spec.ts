import { describe, expect, it } from 'vitest';
import { detectSmartMeta } from './smartDetect';

const detect = (text: string) => detectSmartMeta(text, 'text');

describe('智能识别 · 颜色', () => {
  it('统一输出大写六位色值、RGB 和 HSL', () => {
    const blue = {
      hex: '#3B82F6', rgbLabel: 'rgb(59, 130, 246)', hslLabel: 'hsl(217, 91%, 60%)', alpha: 1,
    };
    expect(detect('  #3b82F6  ').color).toEqual(blue);
    expect(detect('RGB(59,130,246)').color).toEqual(blue);
    expect(detect('#abc').color?.hex).toBe('#AABBCC');
    expect(detect('#888').color?.hslLabel).toBe('hsl(0, 0%, 53%)');
  });

  it('八位颜色分离透明度，零透明度也保留', () => {
    const color = detect('#11223380').color!;
    expect(color.hex).toBe('#112233');
    expect(color.alpha).toBeCloseTo(128 / 255, 6);
    expect(detect('#00000000').color?.alpha).toBe(0);
    expect(detect('rgba(255, 0, 0, .5)').color).toEqual({
      hex: '#FF0000', rgbLabel: 'rgba(255, 0, 0, 0.5)', hslLabel: 'hsla(0, 100%, 50%, 0.5)', alpha: 0.5,
    });
  });

  it.each([
    ['hsl(120, 100%, 50%)', '#00FF00', 1],
    ['hsla(240deg, 100%, 50%, 0.25)', '#0000FF', 0.25],
    ['hsl(-60 100% 50% / 80%)', '#FF00FF', 0.8],
    ['rgb(100% 50% 0% / 0)', '#FF8000', 0],
    ['hsl(360, 0%, 100%)', '#FFFFFF', 1],
    ['hsl(30, 50%, 20%)', '#4D331A', 1],
  ] as const)('%s 的色值和透明度', (value, hex, alpha) => {
    expect(detect(value).color).toMatchObject({ hex, alpha });
  });

  it('部分命中、越界、空参数、单位和分隔符错误均不识别', () => {
    for (const value of [
      '#xyz', 'abc', '#12345', '#fff 后缀', 'rgb(1,,3)', 'rgb(1,2,3,4)', 'rgb(-1,2,3)',
      'rgb(1 2,3)', 'rgb(256,0,0)', 'rgba(1,2,3,1.1)', 'rgba(1,2,3)', 'hsl(20,50,50)',
      'hsl(0,101%,10%)', 'hsla(0,0%,50%,)', 'hsl(1 2% 3% / 1 / 1)', 'rgb(0x1,2,3)',
    ]) expect(detect(value).color, value).toBeUndefined();
  });
});

describe('智能识别 · 结构', () => {
  it('只数 JSON 顶层键或元素，空对象和空数组都能识别', () => {
    expect(detectSmartMeta(' {"a":[1,2],"b":null} ', 'code').json).toEqual({ rootType: 'object', itemCount: 2 });
    expect(detect('[1,{"a":true},null]').json).toEqual({ rootType: 'array', itemCount: 3 });
    expect(detect('{}').json?.itemCount).toBe(0);
    expect(detect('[]').json?.itemCount).toBe(0);
    for (const value of ['null', 'false', '42', '"文本"', '{bad}', '[1,]']) {
      expect(detect(value).json).toBeUndefined();
    }
  });

  it('时间戳秒与毫秒均能还原，ISO 用 UTC，本地时间独立于测试机时区', () => {
    const ms = 1_700_000_000_000;
    const d = new Date(ms);
    const pad = (value: number) => String(value).padStart(2, '0');
    const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(pad).join('-');
    const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
    const stamp = { ms, iso: '2023-11-14T22:13:20.000Z', local: day + ' ' + time };
    expect(detectSmartMeta(String(ms / 1000), 'number').timestamp).toEqual({ ...stamp, unit: 'seconds' });
    expect(detect(String(ms)).timestamp).toEqual({ ...stamp, unit: 'ms' });
    expect(detect(String(ms + 123)).timestamp?.iso).toBe('2023-11-14T22:13:20.123Z');
  });

  it('时间窗口含两端，只允许 10 或 13 位整数', () => {
    const min = Date.UTC(2000, 0, 1);
    const max = Date.UTC(2100, 0, 1);
    expect(detect(String(min).padStart(13, '0')).timestamp?.ms).toBe(min);
    expect(detect(String(max / 1000)).timestamp?.ms).toBe(max);
    for (const value of [
      String(min - 1).padStart(13, '0'), String(max + 1), '0000000000', '170000000', '123456789012',
      '1700000000.1', '-1700000000', '1e9', '时间 1700000000',
    ]) expect(detect(value).timestamp).toBeUndefined();
  });

  it('URL 依照 URL API 解析，保留参数顺序、重复键、空值和非默认端口', () => {
    expect(detectSmartMeta(' HTTPS://Example.org:8080/log?q=a+b&q=%E4%B8%AD&empty#page ', 'link').url)
      .toEqual({
        protocol: 'https:', host: 'example.org:8080', pathname: '/log',
        params: [{ key: 'q', value: 'a b' }, { key: 'q', value: '中' }, { key: 'empty', value: '' }],
      });
    expect(detect('http://example.org').url?.params).toEqual([]);
    for (const value of [
      'example.org', 'file:///path', 'ftp://example.org', 'https://', 'https:///example.org',
      'http://example.org:99999', 'https://example.org/a b', 'https://example.org\nhttps://example.org/b',
    ]) expect(detect(value).url).toBeUndefined();
  });
});

describe('智能识别 · Base64 预览', () => {
  const encode = (value: string) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));

  it('中英文标点混排的 UTF-8 文本可从 Base64 预览完整还原并重新编码', () => {
    const text = '剪贴板酱 v2.0：桌面工作台，复制、粘贴！(完成)';
    const encoded = encode(text);
    const preview = detectSmartMeta(' \r\n' + encoded + '\t', 'code').base64;
    expect(preview).toEqual({ decoded: text });
    expect(encode(preview!.decoded)).toBe(encoded);
  });

  it('仅去掉外层空白，识别普通英文、中文与自然换行', () => {
    expect(detect('  Q2xpcGNoYW4gdjIuMA==\n').base64).toEqual({ decoded: 'Clipchan v2.0' });
    const text = '你好剪贴板\r\n第二行\t结尾';
    expect(detect(encode(text)).base64?.decoded).toBe(text);
  });

  it('排除短串、非法字符、非规范补位、错误 UTF-8、控制字节和乱码', () => {
    const encoded = encode('Clipchan v2.0');
    for (const value of [
      encode('Hi'), encoded.slice(0, -1), encoded.slice(0, -3) + 'B==', encoded.slice(0, 5) + '\n' + encoded.slice(5),
      'ordinary text', '12345678', btoa('\xff'.repeat(6)), encode('剪贴板\u0000'), encode('剪贴板\u0080'),
      encode('剪贴板\ufffd'), encode('      '),
    ]) expect(detect(value).base64).toBeUndefined();
  });

  it('完成全文校验后才截取预览，边界不拆代理对', () => {
    const prefix = '文'.repeat(1999);
    expect(detect(encode(prefix + '𠀀后文')).base64?.decoded).toBe(prefix);
    expect(detect(encode(prefix + '本后文')).base64?.decoded).toBe(prefix + '本');
    expect(detect(encode(prefix + '本后文\u0001')).base64).toBeUndefined();
  });
});

describe('智能识别 · 原文统计', () => {
  it('按码点计字符，英文数字连写算一词，汉字逐字计，支持三种换行', () => {
    const text = ' A1_2 中文𠀀\r\nHi!\r\n末行\n';
    expect(detect(text).stats).toEqual({ chars: Array.from(text).length, lines: 4, words: 8 });
    expect(detect('a\rb').stats).toEqual({ chars: 3, lines: 2, words: 2 });
    expect(detect('').stats).toEqual({ chars: 0, lines: 0, words: 0 });
    expect(detect('  ').stats).toEqual({ chars: 2, lines: 1, words: 0 });
  });

  it('图片与文件说明只给统计，不将展示文字当作正文', () => {
    for (const kind of ['image', 'files'] as const) {
      expect(detectSmartMeta('#abc', kind)).toEqual({ stats: { chars: 4, lines: 1, words: 1 } });
    }
  });
});
