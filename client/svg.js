import { connectorPoints, FONT_SIZE, LINE_HEIGHT, shapeTextLines } from './geometry.js';
import { BOARD_BACKGROUND, BOARD_STROKE, CONNECTOR_COLOR, SHAPE_FILL, STICKY_FILL, shapeTextColor } from './board-theme.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function toSvg(objects) {
  const byId = new Map(objects);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [, o] of objects) {
    if (o.from) continue;
    x1 = Math.min(x1, o.x, o.x + o.w); y1 = Math.min(y1, o.y, o.y + o.h);
    x2 = Math.max(x2, o.x, o.x + o.w); y2 = Math.max(y2, o.y, o.y + o.h);
  }
  if (x1 === Infinity) { x1 = y1 = 0; x2 = y2 = 100; }
  const width = x2 - x1 + 40, height = y2 - y1 + 40;
  const line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${CONNECTOR_COLOR}" marker-end="url(#a)"/>`;
  const shape = ([, o]) => {
    if (o.type === 'connector') {
      const points = connectorPoints(o, byId);
      return points ? line(points.slice(0, 2), points.slice(2)) : '';
    }
    const style = `fill="${o.type === 'sticky' ? STICKY_FILL : ['rect', 'ellipse'].includes(o.type) ? SHAPE_FILL : 'none'}" stroke="${['sticky', 'text'].includes(o.type) ? 'none' : BOARD_STROKE}"`;
    const box = o.type === 'ellipse' ? `<ellipse cx="${o.x + o.w / 2}" cy="${o.y + o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" ${style}/>` : `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" ${style}/>`;
    const lines = shapeTextLines(o);
    return box + lines.map((l, i) => `<text x="${o.x + o.w / 2}" y="${o.y + o.h / 2 + (i - (lines.length - 1) / 2) * LINE_HEIGHT}" text-anchor="middle" dominant-baseline="central" fill="${shapeTextColor(o.type)}" font-size="${FONT_SIZE}" font-family="sans-serif">${esc(l)}</text>`).join('');
  };
  const ordered = [...objects.filter(([, o]) => o.type === 'connector'), ...objects.filter(([, o]) => o.type !== 'connector')];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x1 - 20} ${y1 - 20} ${width} ${height}"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M0 0L10 5L0 10z" fill="${CONNECTOR_COLOR}"/></marker></defs><rect x="${x1 - 20}" y="${y1 - 20}" width="${width}" height="${height}" fill="${BOARD_BACKGROUND}"/>${ordered.map(shape).join('')}</svg>`;
  return { svg, width, height };
}
