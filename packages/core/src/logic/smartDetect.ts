import type { Kind } from '../types';

export interface ColorMeta {
  /** 固定为 #RRGGBB，大写。透明度单列，两个函数式标签保留透明度。 */
  hex: string;
  rgbLabel: string;
  hslLabel: string;
  alpha: number;
}

export interface JsonMeta {
  rootType: 'object' | 'array';
  itemCount: number;
}

export interface TimestampMeta {
  unit: 'seconds' | 'ms';
  ms: number;
  iso: string;
  local: string;
}

export interface UrlMeta {
  protocol: string;
  host: string;
  pathname: string;
  params: Array<{ key: string; value: string }>;
}

export interface Base64Meta {
  /** 仅供预览。完整解码须使用原文，不能用截断后的值做转换。 */
  decoded: string;
}

export interface TextStats {
  chars: number;
  lines: number;
  words: number;
}

export interface SmartMeta {
  stats: TextStats;
  color?: ColorMeta;
  json?: JsonMeta;
  timestamp?: TimestampMeta;
  url?: UrlMeta;
  base64?: Base64Meta;
}

type Triple = [number, number, number];

/** H、S、L 的单位分别为度、百分数、百分数。 */
function hslToRgb(h: number, s: number, l: number): Triple {
  const lightness = l / 100;
  const amplitude = Math.min(lightness, 1 - lightness) * s / 100;
  function channel(offset: number): number {
    const k = (offset + h / 30) % 12;
    const value = lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255);
  }
  return [channel(0), channel(8), channel(4)];
}

function rgbToHsl(r: number, g: number, b: number): Triple {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const delta = hi - lo;
  const lightness = Math.round((hi + lo) * 100 / 510);
  if (delta === 0) return [0, 0, lightness];
  const hue = hi === r ? (g - b) / delta
    : hi === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  const saturation = delta / (255 - Math.abs(hi + lo - 255));
  return [Math.round(hue * 60 + 360) % 360, Math.round(saturation * 100), lightness];
}

function describeColor(rgb: Triple, alpha: number, hsl = rgbToHsl(...rgb)): ColorMeta {
  const hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
  const [h, s, l] = hsl;
  const suffix = alpha === 1 ? ')' : ', ' + Number(alpha.toFixed(5)) + ')';
  return {
    hex,
    rgbLabel: (alpha === 1 ? 'rgb(' : 'rgba(') + rgb.join(', ') + suffix,
    hslLabel: (alpha === 1 ? 'hsl(' : 'hsla(') + h + ', ' + s + '%, ' + l + '%' + suffix,
    alpha,
  };
}

/** 数值或百分比。拒绝越界与不完整数值，避免把普通文本误判为色值。 */
function component(value: string, max: number): number {
  if (!/^[+]?(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return NaN;
  const n = value.endsWith('%') ? Number(value.slice(0, -1)) * max / 100 : Number(value);
  return n <= max ? n : NaN;
}

function detectColor(value: string): ColorMeta | undefined {
  if (/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    const hex = value.length === 4 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1);
    const byte = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return describeColor([byte(0), byte(2), byte(4)], hex.length === 8 ? byte(6) / 255 : 1);
  }

  const match = /^(rgb|hsl)(a?)\(([^()]*)\)$/i.exec(value);
  if (!match) return;
  const body = match[3]!.trim();
  const comma = body.includes(',');
  // 两套分隔语法分别解析，防止混用或缺参数时被 split 吞掉。
  let parts: string[];
  let alpha = 1;
  if (comma) {
    parts = body.split(',').map((v) => v.trim());
    if (match[2]) alpha = component(parts.pop()!, 1);
  } else {
    const sides = body.split('/');
    if (sides.length > 2 || (match[2] && sides.length !== 2)) return;
    parts = sides[0]!.trim().split(/\s+/);
    if (sides[1] !== undefined) alpha = component(sides[1].trim(), 1);
  }
  if (parts.length !== 3 || !Number.isFinite(alpha)) return;
  const [first, second, third] = parts as [string, string, string];
  if (match[1]!.toLowerCase() === 'rgb') {
    const rgb = parts.map((v) => Math.round(component(v, 255))) as Triple;
    if (rgb.every(Number.isFinite)) return describeColor(rgb, alpha);
    return;
  }
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:deg)?$/i.test(first)) return;
  if (!second.endsWith('%') || !third.endsWith('%')) return;
  const h = Number(first.replace(/deg$/i, '')) % 360;
  const s = component(second, 100);
  const l = component(third, 100);
  if (![h, s, l].every(Number.isFinite)) return;
  const hsl: Triple = [h < 0 ? h + 360 : h, s, l];
  return describeColor(hslToRgb(...hsl), alpha, hsl);
}

function detectJson(value: string): JsonMeta | undefined {
  if (!value.startsWith('{') && !value.startsWith('[')) return;
  try {
    const root: unknown = JSON.parse(value);
    if (Array.isArray(root)) return { rootType: 'array', itemCount: root.length };
    if (typeof root === 'object' && root !== null) {
      return { rootType: 'object', itemCount: Object.keys(root).length };
    }
  } catch {
    // 截断或编辑中的 JSON 仍可作为普通文本展示。
  }
}

function detectTimestamp(value: string): TimestampMeta | undefined {
  if (!/^(?:\d{10}|\d{13})$/.test(value)) return;
  const unit = value.length === 10 ? 'seconds' : 'ms';
  const ms = Number(value) * (unit === 'seconds' ? 1000 : 1);
  if (ms < Date.UTC(2000, 0, 1) || ms > Date.UTC(2100, 0, 1)) return;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
  return { unit, ms, iso: d.toISOString(), local: date + ' ' + time };
}

/** 只做结构解析，不查 DNS、不访问链接。要求显式协议和主机，禁用 URL 的容错补斜杠。 */
export function parseHttpUrl(value: string): URL | undefined {
  if (!/^https?:\/\/[^/?#]/i.test(value) || /[\s\\\p{Cc}]/u.test(value)) return;
  try {
    return new URL(value);
  } catch {
    return;
  }
}

/** 以小块生成二进制串，避免长文本一次展开所有字节导致调用栈溢出。 */
export function encodeBase64Text(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 严格标准 Base64 + UTF-8。保留开头的 BOM，拒绝错误补位和无效字节。 */
export function decodeBase64Text(value: string): string | undefined {
  const input = value.trim();
  if (!input || input.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input)) return;
  try {
    const binary = atob(input);
    if (btoa(binary) !== input) return;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return;
  }
}

function detectBase64(value: string): Base64Meta | undefined {
  if (value.length < 8) return;
  const decoded = decodeBase64Text(value);
  // 允许自然换行和制表，排除其余 C0/C1 控制字符、替换字符和纯空白。
  if (!decoded?.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ufffd]/u.test(decoded)) return;
  const preview = decoded.slice(0, 2000);
  return { decoded: preview.replace(/[\ud800-\udbff]$/, '') };
}

function textStats(text: string): TextStats {
  // 原文计数。补充平面字符只算一次，CRLF 算一个换行。
  const chars = text.length - (text.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);
  const lines = text.length ? 1 + (text.match(/\r\n?|\n/g)?.length ?? 0) : 0;
  const words = text.match(/\p{Script=Han}|[A-Za-z0-9]+/gu)?.length ?? 0;
  return { chars, lines, words };
}

/** 只返回命中的元数据。图片和文件的说明文字不参与内容识别。 */
export function detectSmartMeta(text: string, kind: Kind): SmartMeta {
  const meta: SmartMeta = { stats: textStats(text) };
  const value = text.trim();
  if (!value || kind === 'image' || kind === 'files') return meta;

  const color = detectColor(value);
  if (color) meta.color = color;
  const json = detectJson(value);
  if (json) meta.json = json;
  const timestamp = detectTimestamp(value);
  if (timestamp) meta.timestamp = timestamp;
  const url = parseHttpUrl(value);
  if (url) {
    const { protocol, host, pathname, searchParams } = url;
    const params = Array.from(searchParams, ([key, value]) => ({ key, value }));
    meta.url = { protocol, host, pathname, params };
  }
  const base64 = detectBase64(value);
  if (base64) meta.base64 = base64;
  return meta;
}
