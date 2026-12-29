/**
 * 右键菜单的纯逻辑：菜单项装配 + 视口钳位。
 * 单独抽出来的原因：仓库测试跑在 node 环境（无 jsdom），能测的只有纯函数。
 */

export type MenuAction =
  | 'copy'
  | 'paste'
  | 'paste-plain'
  | 'pin-to-screen'
  | 'enqueue-stack'
  | 'save-snippet'
  | 'view'
  | 'ocr'
  | 'qr'
  | 'optimize'
  | 'assist'
  | 'tags'
  | 'folder'
  | 'pin'
  | 'remove';

export interface MenuItem {
  action: MenuAction;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
}

/** 装配菜单项所需的卡片信息（与 ClipItemDTO 的对应字段同构）。 */
export interface MenuSource {
  kind: string;
  pinned: boolean;
  truncated?: boolean;
  hasFullText?: boolean;
}

const DEFAULT_MARGIN = 8;

/** 查看与识别优先，复制和各类投递相邻，删除始终放最后。 */
export function menuItemsFor(item: MenuSource): MenuItem[] {
  const isImage = item.kind === 'image';
  const items: MenuItem[] = [];

  if (isImage || item.truncated === true || item.hasFullText === true) {
    items.push({ action: 'view', label: isImage ? '查看大图' : '查看全文' });
  }

  // 只给图片：OCR 的输入是图片记录，文本记录没有可识别的像素。
  if (isImage) items.push({ action: 'ocr', label: '识别文字' });
  // 同样只给图片：二维码得从像素里解，且文案不带省略号 —— 点了立刻开面板识别，
  // 不像「标签…」那样还要再选一次。
  if (isImage) items.push({ action: 'qr', label: '识别二维码' });

  items.push({ action: 'copy', label: '复制到剪贴板' });
  items.push({ action: 'paste', label: '复制并粘贴' });

  // 只给文本类记录：图片没有"纯文本"可贴，文件列表贴成纯文本会退化成路径串。
  if (!isImage) items.push({ action: 'paste-plain', label: '粘贴为纯文本' });

  items.push({ action: 'enqueue-stack', label: '加入顺序粘贴队列', hint: 'Ctrl+Shift+S' });
  items.push({ action: 'pin-to-screen', label: '贴图置顶', hint: 'Ctrl+T' });
  if (!isImage && item.kind !== 'files') items.push({ action: 'save-snippet', label: '存入片段库' });

  if (!isImage) items.push({ action: 'optimize', label: '优化提示词' });

  // 只给文本：AI 助手处理的是文本内容，图片记录没有可翻译/总结的文字。
  // 文案带省略号：点了先开面板选动作，不是立刻执行。
  if (!isImage) items.push({ action: 'assist', label: 'AI 助手…' });

  // ★ 标签与文件夹对文本和图片**都**给：它们是记录级属性（items.tags / items.folder_id
  //   两列与 kind 无关），不是内容级操作。图片记录同样需要"这是哪张图"的归类，
  //   按 kind 砍掉只会逼用户为同一件事准备两种操作路径。
  items.push({ action: 'tags', label: '标签…' });
  items.push({ action: 'folder', label: '移动到文件夹…' });

  items.push({ action: 'pin', label: item.pinned ? '取消收藏' : '收藏', hint: 'Ctrl+D' });
  items.push({ action: 'remove', label: '删除', danger: true });

  return items;
}

/**
 * 把菜单左上角钳进视口；下方放不下时上翻，翻上去仍越界再钳一次（不允许出负坐标）。
 * 视口小于菜单本身时以 margin 为下限，宁可溢出右/下边也不让左上角飞出屏幕。
 */
export function clampMenuPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin: number = DEFAULT_MARGIN,
): { x: number; y: number } {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);

  let left = Math.min(Math.max(x, margin), maxX);
  let top = Math.min(Math.max(y, margin), maxY);

  if (y + size.height > viewport.height - margin) {
    top = Math.min(Math.max(y - size.height, margin), maxY);
  }

  return { x: left, y: top };
}
