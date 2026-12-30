import React, { useEffect, useState } from 'react';
import { accountToken, claims, logout, openBoard } from './session.js';
import { commentThreads } from './comments.js';

const backendUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
export const apiUrl = path => `${backendUrl}/api/${path}`;
export const websocketUrl = () => (backendUrl || location.origin).replace(/^http/, 'ws') + '/ws';
export const call = (path, token, body, method = body ? 'POST' : 'GET') => fetch(apiUrl(path), { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) })
  .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
const fail = e => alert(e.message);

export function Navbar({ name }) {
  const account = accountToken();
  return <nav className="navbar">
    <div className="nav-brand"><a className="brand" href={account ? '#home' : '#login'}>Mirro</a></div>
    <div className="nav-user"><span>{account ? claims(account).name : name}</span><button onClick={logout}>Logout</button></div>
  </nav>;
}

export function Home({ token }) {
  const [list, setList] = useState([]);
  const [deletionAvailable, setDeletionAvailable] = useState(false);
  const load = () => call('workspaces', token).then(d => { setList(d.workspaces); setDeletionAvailable(d.deletionAvailable === true); }).catch(fail);
  useEffect(() => { load(); }, []);
  const post = (path, body) => call(path, token, body).then(load).catch(fail);
  const remove = (path, message) => { if (confirm(message)) call(path, token, undefined, 'DELETE').then(d => { if (d.warning) alert(d.warning); return load(); }).catch(fail); };
  const ask = q => prompt(q)?.trim();
  return <><Navbar /><main className="workspaces"><div className="workspace-heading"><div><h1>Workspaces</h1></div>
    <button className="primary" onClick={() => { const name = ask('Workspace name'); if (name) post('workspaces', { name }); }}>+ New workspace</button></div>
    <div className="workspace-grid">{list.map(w => <section className="workspace-card" key={w._id}><div className="card-kicker"><span>Workspace</span>{w.role && <span>{w.role[0].toUpperCase() + w.role.slice(1)}</span>}</div><h2>{w.name}</h2>
      <div className="workspace-actions"><button onClick={() => { const name = ask('Board name'); if (name) post(`workspaces/${w._id}/boards`, { name }); }}>+ New board</button>
      <button onClick={() => { const email = ask('Member email'), role = email && ask('Role: editor, commenter or viewer'); if (role) post(`workspaces/${w._id}/members`, { email, role }); }}>Invite member</button>
      {w.role === 'owner' && <button className="danger workspace-delete" aria-label={`Delete workspace ${w.name}`} title={deletionAvailable ? 'Delete workspace' : 'Deletion is not enabled on the server'} disabled={!deletionAvailable} onClick={() => remove(`workspaces/${w._id}`, `Delete workspace "${w.name}" and all its boards?`)}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7" /></svg></button>}</div>
      <div className="board-list">{w.boards.map(b => <div className="board-row" key={b._id}><button className="board-open" onClick={() => call(`boards/${b._id}/open`, token, {}).then(d => openBoard(b._id, d.token)).catch(fail)}>{b.name}</button>
        {w.role === 'owner' && <button className="danger" aria-label={`Delete board ${b.name}`} disabled={!deletionAvailable} title={deletionAvailable ? 'Delete board' : 'Deletion is not enabled on the server'} onClick={() => remove(`boards/${b._id}`, `Delete board "${b.name}"?`)}>Delete</button>}</div>)}
        {!w.boards.length && <p className="empty-boards">No boards yet</p>}</div>
    </section>)}</div>
  </main></>;
}

export function Panel({ id, token, role, name, sel, comments, reload, children }) {
  const [versions, setVersions] = useState(null);
  const key = 'read-' + id + name;
  const [read, setRead] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } });
  const edit = role === 'owner' || role === 'editor', canComment = role !== 'viewer';
  const history = () => call(`boards/${id}/versions`, token).then(d => setVersions(d.versions)).catch(fail);
  const comment = (oid, parent) => { const text = prompt('Comment (use @name to mention)'); if (text) call(`boards/${id}/comments`, token, { oid, text, parent }).then(reload).catch(fail); };
  const unread = comments.filter(c => (c.mentions || []).some(m => m === name || m === name.split('@')[0]) && !read.includes(c._id));
  const mark = () => { const next = [...read, ...unread.map(c => c._id)]; setRead(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch {} };
  const thread = nodes => nodes.map(({ comment: c, replies }) => <div key={c._id} className="comment">
    <b>{c.by}</b>: {c.text} {canComment && <button onClick={() => comment(c.oid, c._id)}>Reply</button>}<div className="replies">{thread(replies)}</div></div>);
  return <aside className="tools-panel" tabIndex={0} aria-label="Board tools">
    {children}
    <section><h3>Comments</h3>
    {unread.length > 0 && <div>🔔 {unread.length} new mention(s): {unread.map(c => c.text).join(' | ')} <button onClick={mark}>Mark read</button></div>}
    {canComment && <button disabled={sel.length !== 1} onClick={() => comment(sel[0], null)}>Comment on selection</button>}
    {thread(commentThreads(comments))}</section>
    <section><h3>History</h3>
    {edit && <button onClick={() => call(`boards/${id}/versions`, token, {}).then(history).catch(fail)}>Save version</button>}
    <button onClick={history}>History</button>
    {versions?.map(v => <div key={v._id}>{new Date(v.at).toLocaleString()} {edit && <button onClick={() => call(`boards/${id}/versions/${v._id}/restore`, token, {}).catch(fail)}>Restore</button>}</div>)}
    </section>
  </aside>;
}
