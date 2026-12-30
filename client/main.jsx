import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Stage, Layer, Group, Rect, Ellipse, Text, Arrow, Transformer } from 'react-konva';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Home, Navbar, Panel, apiUrl, call, websocketUrl } from './extras.jsx';
import { Tools } from './tools.jsx';
import { accountToken, boardToken, claims, importLegacyLink, login } from './session.js';
import { connectorPoints, FONT_SIZE, LINE_HEIGHT, shapeTextLines } from './geometry.js';
import { BOARD_BACKGROUND, BOARD_STROKE, CONNECTOR_COLOR, SHAPE_FILL, STICKY_FILL, shapeTextColor } from './board-theme.js';
import './style.css';
import { HocuspocusProvider } from '@hocuspocus/provider';

const api = (path, body, token) => fetch(apiUrl(path), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
  .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
const link = (b, t) => `${location.origin}/#board=${b}&token=${t}`;

function Login() {
  const [register, setRegister] = useState(location.hash === '#register');
  const [username, setUsername] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState('');
  const go = e => { e.preventDefault(); api(register ? 'register' : 'login', { username, email, password })
    .then(a => login(a.token))
    .catch(e => setErr(e.message));
  };
  return <main className="auth-page"><div className="auth-layout">
    <form className="auth-card" aria-label={register ? 'Registration' : 'Log in'} onSubmit={go}>
    <div className="brand auth-brand">Mirro</div>
    {register && <label>Username<input required maxLength={40} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>}
    <label>Email<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
    <label>Password<input type="password" required minLength={8} autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
    <button className="primary" type="submit">{register ? 'Register' : 'Log in'}</button>
    <button type="button" className="text-button" onClick={() => { setRegister(!register); setErr(''); }}>{register ? 'Already have an account? Log in' : 'Need an account? Register'}</button>
    {err && <p className="form-error" role="alert">{err}</p>}</form></div></main>;
}

function Board({ id, token }) {
  const { role, name } = claims(token);
  const edit = role === 'owner' || role === 'editor';
  const [s, setS] = useState(null), [, tick] = useState(0);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight - 104 });
  const [connector, setConnector] = useState(null), [editing, setEditing] = useState(null);
  const [connectionError, setConnectionError] = useState('');
  useEffect(() => {
    const doc = new Y.Doc(), map = doc.getMap('objects');
    const provider = new HocuspocusProvider({ url: websocketUrl(), name: id, token, document: doc, onAuthenticationFailed: () => setConnectionError('Board unavailable or session expired.') });
    const local = new IndexeddbPersistence(id, doc);
    const undo = new Y.UndoManager(map, { trackedOrigins: new Set(['me']) });
    const redraw = () => tick(n => n + 1);
    map.observeDeep(redraw); provider.awareness.on('change', redraw);
    setS({ doc, map, provider, undo });
    return () => { provider.destroy(); provider.configuration.websocketProvider.destroy(); local.destroy(); doc.destroy(); };
  }, [id, token]);
  const [sel, setSel] = useState([]), [status, setStatus] = useState('');
  const [comments, setComments] = useState([]);
  const reload = () => call(`boards/${id}/comments`, token).then(d => setComments(d.comments)).catch(e => setStatus(e.message));
  useEffect(() => { reload(); const t = setInterval(reload, 4000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const resize = () => setSize({ width: innerWidth, height: Math.max(0, innerHeight - 104) });
    addEventListener('resize', resize);
    return () => removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    const keydown = e => {
      if (e.key === 'Escape') { setConnector(null); setEditing(null); return; }
      const target = e.target;
      if (!edit || !s || target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (sel.length) { e.preventDefault(); s.doc.transact(() => sel.forEach(id => s.map.delete(id)), 'me'); setSel([]); }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault(); s.undo.undo();
      }
    };
    addEventListener('keydown', keydown);
    return () => removeEventListener('keydown', keydown);
  }, [edit, s, sel]);
  if (!s) return null;
  const { doc, map, provider, undo } = s;
  const change = f => doc.transact(f, 'me');
  const world = p => ({ x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale });
  const add = type => change(() => {
    const p = world({ x: size.width / 2, y: size.height / 2 });
    map.set(crypto.randomUUID(), new Y.Map(Object.entries({ type, x: p.x - 80, y: p.y - 60, w: 160, h: 120, text: type === 'frame' ? 'Frame' : '' })));
  });
  const get = path => fetch(apiUrl(`boards/${id}/${path}`), { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json());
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
    const del = e => { e.evt.preventDefault(); if (edit) change(() => map.delete(oid)); };
    const points = connectorPoints(o.toJSON(), new Map([...map].map(([id, value]) => [id, value.toJSON()])));
    return points && <Arrow key={oid} points={points} stroke={CONNECTOR_COLOR} fill={CONNECTOR_COLOR} hitStrokeWidth={12} onContextMenu={del} onClick={() => setSel([oid])} onTap={() => setSel([oid])} />;
  };
  const peers = [...provider.awareness.getStates()];
  const visible = [...map].filter(([, o]) => {
    if (o.get('type') === 'connector') return false;
    const x = o.get('x') * view.scale + view.x, y = o.get('y') * view.scale + view.y;
    return x < size.width + 200 && y < size.height + 200 && x + o.get('w') * view.scale > -200 && y + o.get('h') * view.scale > -200;
  });
  const canvasClick = e => {
    if (connector) {
      const p = world(e.target.getStage().getPointerPosition());
      if (connector.start) {
        change(() => map.set(crypto.randomUUID(), new Y.Map(Object.entries({ type: 'connector', x: connector.start.x, y: connector.start.y, w: p.x - connector.start.x, h: p.y - connector.start.y, text: '' }))));
        setConnector(null);
      } else setConnector({ start: p });
    } else if (e.target === e.target.getStage()) setSel([]);
  };
  return <div className="board-screen" style={{ '--board-background': BOARD_BACKGROUND }}>
    <Navbar name={name} />
    <div className="bar">
      {edit && Object.entries({ sticky: 'Sticky', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', frame: 'Frame' }).map(([t, label]) => <button key={t} data-label={'+ ' + label} onClick={() => { setConnector(null); add(t); }}>+ {label}</button>)}
      {edit && <button data-label="Connector" aria-pressed={!!connector} onClick={() => setConnector(connector ? null : {})}>Connector</button>}
      {edit && <><button data-label="Undo" onClick={() => undo.undo()}>Undo</button><button data-label="Redo" onClick={() => undo.redo()}>Redo</button></>}
      {edit && sel.length === 2 && <button data-label="Connect" onClick={() => change(() => map.set(crypto.randomUUID(), new Y.Map(Object.entries({ type: 'connector', from: sel[0], to: sel[1], x: 0, y: 0, w: 0, h: 0, text: '' }))))}>Connect</button>}
      {connector && <span className="guidance">{connector.start ? 'Choose end point' : 'Choose start point'} · Esc to cancel</span>}
    </div>
    <Stage width={size.width} height={size.height} className="canvas" draggable={!connector} x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}
      onDragMove={e => e.target === e.target.getStage() && setView(v => ({ ...v, x: e.target.x(), y: e.target.y() }))}
      onClick={canvasClick} onTap={canvasClick}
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
          const box = { width: w, height: h, stroke: BOARD_STROKE, fill: type === 'sticky' ? STICKY_FILL : type === 'frame' || type === 'text' ? undefined : SHAPE_FILL, strokeEnabled: type !== 'text' && type !== 'sticky' };
          if (sel.includes(oid)) Object.assign(box, { stroke: '#82b5ff', strokeEnabled: true, dash: [6, 4] });
          const select = e => { if (!connector) setSel(v => !e.evt.shiftKey ? [oid] : v.includes(oid) ? v.filter(i => i !== oid) : [...v, oid]); };
          return <Group key={oid} id={oid} x={x} y={y} draggable={edit && !connector}
            onClick={select} onTap={select}
            onTransformEnd={e => {
              const n = e.target, sx = n.scaleX(), sy = n.scaleY();
              n.scale({ x: 1, y: 1 });
              change(() => { o.set('x', n.x()); o.set('y', n.y()); o.set('w', Math.max(20, w * sx)); o.set('h', Math.max(20, h * sy)); });
            }}
            onDragEnd={e => change(() => { o.set('x', e.target.x()); o.set('y', e.target.y()); })}
            onDblClick={() => edit && setEditing({ oid, text: text || '' })} onDblTap={() => edit && setEditing({ oid, text: text || '' })}
            onContextMenu={e => { e.evt.preventDefault(); if (edit) change(() => map.delete(oid)); }}>
            {type === 'ellipse' ? <Ellipse {...box} x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} /> : <Rect {...box} />}
            {comments.some(c => c.oid === oid) && <Text text="💬" x={w - 18} y={2} />}
            <Text text={shapeTextLines(o.toJSON()).join('\n')} width={w} height={h} fontSize={FONT_SIZE} fill={shapeTextColor(type)} lineHeight={LINE_HEIGHT / FONT_SIZE} align="center" verticalAlign="middle" listening={false} />
          </Group>;
        })}
        {peers.filter(([c, p]) => c !== doc.clientID && p.cursor).map(([c, p]) => <Text key={c} x={p.cursor.x} y={p.cursor.y} text={'▲ ' + p.cursor.name} fill="#ff91a4" />)}
        {edit && <Transformer rotateEnabled={false} ref={t => t && t.nodes(sel.map(i => t.getStage().findOne('#' + i)).filter(Boolean))} />}
      </Layer>
    </Stage>
    <Panel {...{ id, token, role, name, sel, comments, reload }}>
      <section><h3>Board</h3><div className="board-stats"><span>{role[0].toUpperCase() + role.slice(1)}</span><span>{peers.length} Online</span><span>{map.size} Objects</span></div>{connectionError && <p className="form-error" role="alert">{connectionError}</p>}
      <button onClick={() => { const n = prompt('Display name', name); if (n) api(`boards/${id}/name`, { name: n }, token).then(d => location.assign(link(id, d.token))).catch(e => setStatus(e.message)); }}>Change display name</button>
      {role === 'owner' && ['editor', 'commenter', 'viewer'].map(r => <button key={r} onClick={() => api(`boards/${id}/share`, { role: r }, token).then(d => prompt(r + ' link', link(id, d.token))).catch(e => setStatus(e.message))}>Share: {r[0].toUpperCase() + r.slice(1)}</button>)}</section>
      <section><h3>Tools</h3><Tools {...{ map, change, edit }} centre={() => world({ x: size.width / 2, y: size.height / 2 })} /></section>
      {edit && <>
        <section><h3>AI</h3>
        <button disabled={!sel.length} onClick={() => runAi('cluster')}>AI cluster ({sel.length})</button>
        <button onClick={() => { const t = prompt('Describe the diagram'); if (t) runAi('diagram', t); }}>AI diagram</button>
        <button onClick={() => runAi('summary')}>AI summary</button>
        <button onClick={() => runAi('critique')}>AI critique</button>
        <button onClick={undoAi}>Undo last AI</button>
        <span>{status}</span></section>
      </>}
    </Panel>
    {editing && <div className="modal-backdrop"><form className="edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title" onSubmit={e => { e.preventDefault(); const object = map.get(editing.oid); if (object) change(() => object.set('text', editing.text)); setEditing(null); }}>
      <h2 id="edit-title">Edit</h2><textarea aria-label="Shape text" autoFocus value={editing.text} onChange={e => setEditing({ ...editing, text: e.target.value })} />
      <div><button type="button" onClick={() => setEditing(null)}>Cancel</button><button className="primary" type="submit">Save</button></div>
    </form></div>}
  </div>;
}

const q = new URLSearchParams(location.hash.slice(1));
importLegacyLink(q);
addEventListener('hashchange', () => location.reload());
const id = q.get('board'), account = accountToken(), token = id && boardToken(id);
createRoot(document.getElementById('root')).render(id && token ? <Board id={id} token={token} /> : account && !id && location.hash !== '#login' && location.hash !== '#register' ? <Home token={account} /> : <Login />);
