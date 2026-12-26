import React, { useEffect, useState } from 'react';

const backendUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
export const apiUrl = path => `${backendUrl}/api/${path}`;
export const websocketUrl = () => (backendUrl || location.origin).replace(/^http/, 'ws') + '/ws';
export const call = (path, token, body) => fetch(apiUrl(path), { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) })
  .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
const fail = e => alert(e.message);

export function Home({ token }) {
  const [list, setList] = useState([]);
  const load = () => call('workspaces', token).then(d => setList(d.workspaces)).catch(fail);
  useEffect(() => { load(); }, []);
  const post = (path, body) => call(path, token, body).then(load).catch(fail);
  const ask = q => prompt(q)?.trim();
  return <div style={{ padding: 30 }}><h1>Workspaces</h1>
    <button onClick={() => { const name = ask('Workspace name'); if (name) post('workspaces', { name }); }}>New workspace</button>
    {list.map(w => <div key={w._id}><h3>{w.name}</h3>
      <button onClick={() => { const name = ask('Board name'); if (name) post(`workspaces/${w._id}/boards`, { name }); }}>New board</button>
      <button onClick={() => { const email = ask('Member email'), role = email && ask('Role: editor, commenter or viewer'); if (role) post(`workspaces/${w._id}/members`, { email, role }); }}>Invite</button>
      <ul>{w.boards.map(b => <li key={b._id}><button onClick={() => call(`boards/${b._id}/open`, token, {}).then(d => location.assign(`#board=${b._id}&token=${d.token}`)).catch(fail)}>{b.name}</button></li>)}</ul>
    </div>)}
  </div>;
}

export function Panel({ id, token, role, name, sel, comments, reload }) {
  const [versions, setVersions] = useState(null);
  const key = 'read-' + id + name;
  const [read, setRead] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } });
  const edit = role === 'owner' || role === 'editor', canComment = role !== 'viewer';
  const history = () => call(`boards/${id}/versions`, token).then(d => setVersions(d.versions)).catch(fail);
  const comment = (oid, parent) => { const text = prompt('Comment (use @name to mention)'); if (text) call(`boards/${id}/comments`, token, { oid, text, parent }).then(reload).catch(fail); };
  const unread = comments.filter(c => c.mentions.some(m => m === name || m === name.split('@')[0]) && !read.includes(c._id));
  const mark = () => { const next = [...read, ...unread.map(c => c._id)]; setRead(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch {} };
  const thread = (parent, depth) => comments.filter(c => c.parent === parent).map(c => <div key={c._id} style={{ marginLeft: depth * 12 }}>
    <b>{c.by}</b>: {c.text} {canComment && <button onClick={() => comment(c.oid, c._id)}>Reply</button>}{thread(c._id, depth + 1)}</div>);
  return <div style={{ position: 'fixed', right: 8, bottom: 8, width: 280, maxHeight: '50vh', overflow: 'auto', background: '#f4f4f4', padding: 8, fontSize: 13 }}>
    {unread.length > 0 && <div>🔔 {unread.length} new mention(s): {unread.map(c => c.text).join(' | ')} <button onClick={mark}>Mark read</button></div>}
    {canComment && <button disabled={sel.length !== 1} onClick={() => comment(sel[0], null)}>Comment on selection</button>}
    {edit && <button onClick={() => call(`boards/${id}/versions`, token, {}).then(history).catch(fail)}>Save version</button>}
    <button onClick={history}>History</button>
    {versions?.map(v => <div key={v._id}>{new Date(v.at).toLocaleString()} {edit && <button onClick={() => call(`boards/${id}/versions/${v._id}/restore`, token, {}).catch(fail)}>Restore</button>}</div>)}
    {thread(null, 0)}
  </div>;
}
