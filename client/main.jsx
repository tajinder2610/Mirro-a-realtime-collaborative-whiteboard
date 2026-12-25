import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Stage, Layer, Group, Rect, Ellipse, Text, Arrow, Transformer } from 'react-konva';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Home, Panel, call } from './extras.jsx';
import { Tools } from './tools.jsx';
import { HocuspocusProvider } from '@hocuspocus/provider';

const api = (path, body, token) => fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
  .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
const link = (b, t) => `${location.origin}/#board=${b}&token=${t}`;

function Login() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState('');
  const go = path => api(path, { email, password })
    .then(a => location.assign('#home=' + a.token))
    .catch(e => setErr(e.message));
  return <div style={{ padding: 40 }}><h1>Mirro</h1>
    <input placeholder="email" value={email} onChange={e => setEmail(e.target.value)} />
    <input type="password" placeholder="password (8+)" value={password} onChange={e => setPassword(e.target.value)} />
    <button onClick={() => go('register')}>Register </button>
    <button onClick={() => go('login')}>Log in </button><p>{err}</p></div>;
}

function Board({ id, token }) {
  const { role, name } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  const edit = role === 'owner' || role === 'editor';
  const [s, setS] = useState(null), [, tick] = useState(0);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  useEffect(() => {
    const doc = new Y.Doc(), map = doc.getMap('objects');
    const provider = new HocuspocusProvider({ url: location.origin.replace(/^http/, 'ws') + '/ws', name: id, token, document: doc });
    const local = new IndexeddbPersistence(id, doc);
    const undo = new Y.UndoManager(map, { trackedOrigins: new Set(['me']) });
    const redraw = () => tick(n => n + 1);
    map.observeDeep(redraw); provider.awareness.on('change', redraw);
    setS({ doc, map, provider, undo });
    return () => { provider.destroy(); local.destroy(); doc.destroy(); };
  }, []);
  const [sel, setSel] = useState([]), [status, setStatus] = useState('');
  const [comments, setComments] = useState([]);
  const reload = () => call(`boards/${id}/comments`, token).then(d => setComments(d.comments)).catch(() => {});
  useEffect(() => { reload(); const t = setInterval(reload, 4000); return () => clearInterval(t); }, []);
  if (!s) return null;
  const { doc, map, provider, undo } = s;
  const change = f => doc.transact(f, 'me');
  const world = p => ({ x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale });
  const add = type => change(() => {
    const p = world({ x: innerWidth / 2, y: innerHeight / 2 });
    map.set(crypto.randomUUID(), new Y.Map(Object.entries({ type, x: p.x - 80, y: p.y - 60, w: 160, h: 120, text: type === 'frame' ? 'Frame' : '' })));
  });
  const get = path => fetch(`/api/boards/${id}/${path}`, { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json());
  const runAi = async (kind, input) => {
    try {
      setStatus('queued');
      const { job } = await api(`boards/${id}/ai`, { kind, input, ids: sel }, token);
      const poll = async () => {
        const j = await get('ai/' + job);
        setStatus(j.error || j.status);
        if (!['done', 'failed'].includes(j.status)) setTimeout(poll, 1000);
      };
      poll();
    } catch (e) { setStatus(e.message); }
  };
  const undoAi = async () => {
    const { job } = await get('ai-latest');
    if (job) api(`boards/${id}/ai/${job}/undo`, {}, token).then(() => setStatus('undone')).catch(e => setStatus(e.message));
  };
  const arrow = (oid, o) => {
    const a = map.get(o.get('from')), b = map.get(o.get('to'));
    const del = e => { e.evt.preventDefault(); if (edit) change(() => map.delete(oid)); };
    const line = points => <Arrow key={oid} points={points} stroke="#555" fill="#555" hitStrokeWidth={12} onContextMenu={del} />;
    if (!o.get('from')) return line([o.get('x'), o.get('y'), o.get('x') + o.get('w'), o.get('y') + o.get('h')]);
    if (!a || !b) return null;
    const c = n => [n.get('x') + n.get('w') / 2, n.get('y') + n.get('h') / 2];
    const [x1, y1] = c(a), [x2, y2] = c(b);
    const t = Math.min(1, b.get('w') / 2 / Math.abs(x2 - x1), b.get('h') / 2 / Math.abs(y2 - y1));
    return line([x1, y1, x2 - (x2 - x1) * t, y2 - (y2 - y1) * t]);
  };
  const peers = [...provider.awareness.getStates()];
  const visible = [...map].filter(([, o]) => {
    if (o.get('type') === 'connector') return false;
    const x = o.get('x') * view.scale + view.x, y = o.get('y') * view.scale + view.y;
    return x < innerWidth + 200 && y < innerHeight + 200 && x + o.get('w') * view.scale > -200 && y + o.get('h') * view.scale > -200;
  });
  return <>
    <div className="bar">
      {edit && ['sticky', 'rect', 'ellipse', 'text', 'frame'].map(t => <button key={t} onClick={() => add(t)}>+ {t}</button>)}
      {edit && <><button onClick={() => undo.undo()}>Undo</button><button onClick={() => undo.redo()}>Redo</button></>}
      {role === 'owner' && ['editor', 'commenter', 'viewer'].map(r => <button key={r} onClick={() => api(`boards/${id}/share`, { role: r }, token).then(d => prompt(r + ' link', link(id, d.token)))}>Share: {r}</button>)}
      {edit && sel.length === 2 && <button onClick={() => change(() => map.set(crypto.randomUUID(), new Y.Map(Object.entries({ type: 'connector', from: sel[0], to: sel[1], x: 0, y: 0, w: 0, h: 0, text: '' }))))}>Connect</button>}
      {edit && <>
        <button disabled={!sel.length} onClick={() => runAi('cluster')}>AI cluster ({sel.length})</button>
        <button onClick={() => { const t = prompt('Describe the diagram'); if (t) runAi('diagram', t); }}>AI diagram</button>
        <button onClick={() => runAi('summary')}>AI summary</button>
        <button onClick={() => runAi('critique')}>AI critique</button>
        <button onClick={undoAi}>Undo last AI</button>
        <span>{status}</span>
      </>}
      <button onClick={() => { const n = prompt('Display name', name); if (n) api(`boards/${id}/name`, { name: n }, token).then(d => location.assign(link(id, d.token))); }}>Name: {name}</button>
      <Tools {...{ map, change, edit }} centre={() => world({ x: innerWidth / 2, y: innerHeight / 2 })} />
      <span>{role} · {peers.length} online · {map.size} objects{edit && ' · shift-click selects, double-click edits, right-click deletes'}</span>
    </div>
    <Stage width={innerWidth} height={innerHeight} draggable x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}
      onDragMove={e => e.target === e.target.getStage() && setView(v => ({ ...v, x: e.target.x(), y: e.target.y() }))}
      onClick={e => e.target === e.target.getStage() && setSel([])}
      onWheel={e => {
        e.evt.preventDefault();
        const p = e.target.getStage().getPointerPosition(), w = world(p);
        const scale = Math.min(4, Math.max(0.1, view.scale * (e.evt.deltaY < 0 ? 1.1 : 0.9)));
        setView({ scale, x: p.x - w.x * scale, y: p.y - w.y * scale });
      }}
      onMouseMove={e => provider.setAwarenessField('cursor', { ...world(e.target.getStage().getPointerPosition()), name })}>
      <Layer>
        {[...map].filter(([, o]) => o.get('type') === 'connector').map(([oid, o]) => arrow(oid, o))}
        {visible.map(([oid, o]) => {
          const { type, x, y, w, h, text } = o.toJSON();
          const box = { width: w, height: h, stroke: '#555', fill: type === 'sticky' ? '#ffe566' : type === 'frame' || type === 'text' ? undefined : '#fff', strokeEnabled: type !== 'text' && type !== 'sticky' };
          if (sel.includes(oid)) Object.assign(box, { stroke: '#06c', strokeEnabled: true, dash: [6, 4] });
          return <Group key={oid} id={oid} x={x} y={y} draggable={edit}
            onClick={e => setSel(v => !e.evt.shiftKey ? [oid] : v.includes(oid) ? v.filter(i => i !== oid) : [...v, oid])}
            onTransformEnd={e => {
              const n = e.target, sx = n.scaleX(), sy = n.scaleY();
              n.scale({ x: 1, y: 1 });
              change(() => { o.set('x', n.x()); o.set('y', n.y()); o.set('w', Math.max(20, w * sx)); o.set('h', Math.max(20, h * sy)); });
            }}
            onDragEnd={e => change(() => { o.set('x', e.target.x()); o.set('y', e.target.y()); })}
            onDblClick={() => { const t = edit && prompt('Text', text); if (typeof t === 'string') change(() => o.set('text', t)); }}
            onContextMenu={e => { e.evt.preventDefault(); if (edit) change(() => map.delete(oid)); }}>
            {type === 'ellipse' ? <Ellipse {...box} x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} /> : <Rect {...box} />}
            {comments.some(c => c.oid === oid) && <Text text="💬" x={w - 18} y={2} />}
            <Text text={text} width={w} height={h} padding={8} fontSize={16} />
          </Group>;
        })}
        {peers.filter(([c, p]) => c !== doc.clientID && p.cursor).map(([c, p]) => <Text key={c} x={p.cursor.x} y={p.cursor.y} text={'▲ ' + p.cursor.name} fill="#d33" />)}
        {edit && <Transformer rotateEnabled={false} ref={t => t && t.nodes(sel.map(i => t.getStage().findOne('#' + i)).filter(Boolean))} />}
      </Layer>
    </Stage>
    <Panel {...{ id, token, role, name, sel, comments, reload }} />
  </>;
}

const q = new URLSearchParams(location.hash.slice(1));
addEventListener('hashchange', () => location.reload());
createRoot(document.getElementById('root')).render(q.get('home') ? <Home token={q.get('home')} /> : q.get('board') ? <Board id={q.get('board')} token={q.get('token')} /> : <Login />);
