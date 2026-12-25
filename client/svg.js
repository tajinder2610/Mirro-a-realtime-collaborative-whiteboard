const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function toSvg(objects) {
  const byId = new Map(objects);
  const centre = o => [o.x + o.w / 2, o.y + o.h / 2];
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [, o] of objects) {
    if (o.from) continue;
    x1 = Math.min(x1, o.x, o.x + o.w); y1 = Math.min(y1, o.y, o.y + o.h);
    x2 = Math.max(x2, o.x, o.x + o.w); y2 = Math.max(y2, o.y, o.y + o.h);
  }
  if (x1 === Infinity) { x1 = y1 = 0; x2 = y2 = 100; }
  const width = x2 - x1 + 40, height = y2 - y1 + 40;
  const line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#555" marker-end="url(#a)"/>`;
  const shape = ([, o]) => {
    if (o.type === 'connector') {
      if (!o.from) return line([o.x, o.y], [o.x + o.w, o.y + o.h]);
      const a = byId.get(o.from), b = byId.get(o.to);
      if (!a || !b) return '';
      const p = centre(a), q = centre(b);
      const t = Math.min(1, b.w / 2 / Math.abs(q[0] - p[0]), b.h / 2 / Math.abs(q[1] - p[1]));
      return line(p, [q[0] - (q[0] - p[0]) * t, q[1] - (q[1] - p[1]) * t]);
    }
    const style = `fill="${o.type === 'sticky' ? '#ffe566' : 'none'}" stroke="${['sticky', 'text'].includes(o.type) ? 'none' : '#555'}"`;
    const box = o.type === 'ellipse' ? `<ellipse cx="${o.x + o.w / 2}" cy="${o.y + o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" ${style}/>` : `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" ${style}/>`;
    const size = Math.max(8, Math.floor((o.w - 16) / 9));
    const lines = String(o.text || '').split('\n').flatMap(l => l.match(new RegExp(`.{1,${size}}(\\s|$)|.{1,${size}}`, 'g')) || ['']);
    return box + lines.map((l, i) => `<text x="${o.x + 8}" y="${o.y + 22 + i * 19}" font-size="16" font-family="sans-serif">${esc(l)}</text>`).join('');
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x1 - 20} ${y1 - 20} ${width} ${height}"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="#555"/></marker></defs><rect x="${x1 - 20}" y="${y1 - 20}" width="${width}" height="${height}" fill="#fff"/>${objects.map(shape).join('')}</svg>`;
  return { svg, width, height };
}
