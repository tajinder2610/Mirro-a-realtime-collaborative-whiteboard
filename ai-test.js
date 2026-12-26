// Start the server with GEMINI_API_KEY=mock GEMINI_URL=http://localhost:4010
import http from 'node:http';
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d).on('end', () => {
    const p = JSON.parse(body).contents[0].parts[0].text;
    const out = p.startsWith('Group') ? { themes: [{ label: 'T', ids: JSON.parse(p.split('data:\n')[1]).map(o => o.id) }] }
      : p.startsWith('Design') ? { nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] }
        : p.startsWith('Critique') ? { comments: [{ id: JSON.parse(p.split('data:\n')[1])[0].id, text: 'c' }] }
        : { summary: 'S', actions: ['x'] };
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
  });
}).listen(4010);
const call = async (path, token, body) => (await fetch('http://localhost:3000/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) })).json();
const s = await call('eval/session', '', {});
const b = `boards/${s.board_id}`, t = s.editor_token;
const list = async () => (await call(b + '/objects', t)).objects;
const { id } = await call(b + '/objects', t, { type: 'sticky', text: 'n' });
for (const [kind, added] of [['cluster', 1], ['diagram', 3], ['summary', 1]]) {
  const before = JSON.stringify(await list()), n = (await list()).length;
  const { job } = await call(b + '/ai', t, { kind, input: 'x', ids: [id] });
  await new Promise(r => setTimeout(r, 1500));
  const done = (await call(`${b}/ai/${job}`, t)).status === 'done' && (await list()).length === n + added;
  await call(`${b}/ai/${job}/undo`, t, {});
  const ok = done && JSON.stringify(await list()) === before;
  console.log((ok ? 'PASS ' : 'FAIL ') + kind + ' applies and undoes');
  if (!ok) process.exitCode = 1;
}
const j = await call(b + '/ai', t, { kind: 'critique' });
await new Promise(r => setTimeout(r, 1500));
const noted = (await call(b + '/comments', t)).comments.some(c => c.by === 'AI') && (await call(`${b}/ai/${j.job}`, t)).status === 'done';
console.log((noted ? 'PASS ' : 'FAIL ') + 'critique leaves a comment');
const { toSvg } = await import('./client/svg.js');
const ok = toSvg([['a', { type: 'sticky', x: 0, y: 0, w: 160, h: 120, text: '<b>' }]]).svg.includes('&lt;b&gt;');
console.log((ok ? 'PASS ' : 'FAIL ') + 'SVG export escapes text');
if (!noted || !ok) process.exitCode = 1;
mock.close();
