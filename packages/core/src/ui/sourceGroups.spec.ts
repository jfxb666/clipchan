/**
 * 按来源分组的纯逻辑单测（不渲染 SourceGroupList.tsx：仓库没有 jsdom）。
 */
import { describe, expect, it } from 'vitest';
import type { ClipItemDTO } from '../types';
import { UNKNOWN_SOURCE_LABEL, groupBySource, sourceLabel } from './sourceGroups';

function dto(patch: Partial<ClipItemDTO> & { id: string }): ClipItemDTO {
  return { kind: 'text', preview: '', createdAt: 0, pinned: false, source: 'capture', ...patch };
}

describe('sourceLabel', () => {
  it('去掉尾部 .exe（大小写不敏感），其余原样保留', () => {
    expect(sourceLabel('Code.exe')).toBe('Code');
    expect(sourceLabel('code.EXE')).toBe('code');
    expect(sourceLabel('  WeChat.ExE  ')).toBe('WeChat');
    expect(sourceLabel('wezterm-gui')).toBe('wezterm-gui');
    // 只去尾部一层：中间的同名片段属于文件名本身，不能动。
    expect(sourceLabel('Code.exe.bak')).toBe('Code.exe.bak');
  });

  it('缺失 / 空白 / 只剩后缀或目录都算未知来源', () => {
    expect(sourceLabel(undefined)).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel(null)).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel('')).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel('   ')).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel('.exe')).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel('C:\\Private\\')).toBe(UNKNOWN_SOURCE_LABEL);
    expect(sourceLabel('/home/user/.exe')).toBe(UNKNOWN_SOURCE_LABEL);
  });

  it('异常长路径只显示末段，兼容盘符、共享路径及混合分隔符', () => {
    expect(sourceLabel('C:\\' + '应用目录\\'.repeat(256) + 'Code.EXE')).toBe('Code');
    expect(sourceLabel('\\\\server\\private\\Notepad++.eXe')).toBe('Notepad++');
    expect(sourceLabel(' /opt/apps\\editor/tools.exe.bak ')).toBe('tools.exe.bak');
    expect(sourceLabel('C:\\apps/editor')).toBe('editor');
  });

  it('拼接记录不显示来源应用或未知来源', () => {
    expect(sourceLabel('Code.exe', 'merge')).toBe('拼接');
    expect(sourceLabel(undefined, 'merge')).toBe('拼接');
  });
});

describe('groupBySource', () => {
  it('组头与卡片共用来源名，拼接单独成组，路径与文件名聚合', () => {
    const items = [
      dto({ id: 'unknown', sourceApp: '', createdAt: 500 }),
      dto({ id: 'merge1', source: 'merge', sourceApp: 'Code.exe', createdAt: 400 }),
      dto({ id: 'code1', sourceApp: 'C:\\Apps\\Code.EXE', createdAt: 300 }),
      dto({ id: 'merge2', source: 'merge', createdAt: 200 }),
      dto({ id: 'code2', sourceApp: 'Code.exe', createdAt: 100 }),
    ];
    expect(groupBySource(items).map(({ label, items }) => [label, items.map((item) => item.id)])).toEqual([
      ['拼接', ['merge1', 'merge2']],
      ['Code', ['code1', 'code2']],
      [UNKNOWN_SOURCE_LABEL, ['unknown']],
    ]);
  });

  it('组按组内最新 createdAt 倒序，未知来源固定垫底', () => {
    const items = [
      dto({ id: 'a1', sourceApp: 'Code.exe', createdAt: 100 }),
      dto({ id: 'b1', sourceApp: 'chrome.exe', createdAt: 300 }),
      dto({ id: 'a2', sourceApp: 'Code.exe', createdAt: 200 }),
      // 未知来源这条最新，但它必须排在最后 —— 它不是「最活跃的来源」。
      dto({ id: 'u1', createdAt: 900 }),
    ];

    const groups = groupBySource(items);

    expect(groups.map((group) => group.label)).toEqual(['chrome', 'Code', UNKNOWN_SOURCE_LABEL]);
    expect(groups.map((group) => group.key)).toEqual(['chrome', 'Code', UNKNOWN_SOURCE_LABEL]);
    // 组内保持传入顺序（列表已由 SQL 排好，分组不再二次排序）。
    expect(groups[1]!.items.map((item) => item.id)).toEqual(['a1', 'a2']);
  });
});
