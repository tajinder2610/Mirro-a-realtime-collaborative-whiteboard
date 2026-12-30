export const FONT_SIZE = 20;
export const LINE_HEIGHT = 24;

export function connectorPoints(o, byId) {
  if (!o.from) return [o.x, o.y, o.x + o.w, o.y + o.h];
  const a = byId.get(o.from), b = byId.get(o.to);
  if (!a || !b) return null;
  const x1 = a.x + a.w / 2, y1 = a.y + a.h / 2;
  const x2 = b.x + b.w / 2, y2 = b.y + b.h / 2;
  const dx = x2 - x1, dy = y2 - y1;
  if (!dx && !dy) return [x1, y1, x2, y2];
  const t = Math.min(1, dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity);
  return [x1, y1, x2 - dx * t, y2 - dy * t];
}

export function textLines(text, width, height, measure) {
  const maxWidth = Math.max(0, width - 16), maxLines = Math.floor(Math.max(0, height - 16) / LINE_HEIGHT);
  if (!maxLines || !maxWidth || !text) return [];
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const char of paragraph) {
      if (line && measure(line + char) > maxWidth) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
    lines.push(line);
  }
  const firstTooWide = lines.findIndex(line => measure(line) > maxWidth);
  const count = firstTooWide < 0 ? maxLines : Math.min(maxLines, firstTooWide + 1);
  const overflow = lines.length > count || firstTooWide >= 0;
  const visible = lines.slice(0, count);
  if (overflow) {
    const last = visible.length - 1;
    while (visible[last] && measure(visible[last] + '...') > maxWidth) visible[last] = visible[last].slice(0, -1);
    visible[last] = measure('...') <= maxWidth ? visible[last] + '...' : '';
  }
  return visible;
}

let context;
export function measureText(text) {
  context ||= document.createElement('canvas').getContext('2d');
  context.font = `${FONT_SIZE}px sans-serif`;
  return context.measureText(text).width;
}

export function shapeTextLines(o) {
  const factor = o.type === 'ellipse' ? Math.SQRT1_2 : 1;
  return textLines(o.text, o.w * factor, o.h * factor, measureText);
}
