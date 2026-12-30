import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { MongoClient } from 'mongodb';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (fn, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(100); }
  throw new Error('timed out waiting for server or collaborator');
};
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject).listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
});

test('delete endpoints enforce ownership and disconnect collaborators across instances', { skip: !process.env.TEST_MONGO_URI, timeout: 90000 }, async () => {
  const name = 'mt_' + crypto.randomUUID().replaceAll('-', '');
  const uri = new URL(process.env.TEST_MONGO_URI);
  const oldDatabase = uri.pathname.slice(1);
  if (oldDatabase && !uri.searchParams.has('authSource')) uri.searchParams.set('authSource', oldDatabase);
  uri.pathname = '/' + name;
  const mongo = await new MongoClient(process.env.TEST_MONGO_URI).connect();
  const db = mongo.db(name), children = [], providers = [];
  try {
    const ports = [await freePort(), await freePort()];
    for (const port of ports) {
      const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, MONGODB_URI: uri.toString(), JWT_SECRET: 'test-secret', PORT: String(port), REDIS_URL: '', FRONTEND_URL: '', ENABLE_SAFE_DELETION: 'true', ENABLE_EVAL_HOOKS: 'false' }, stdio: 'ignore' });
      children.push(child);
      await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${port}/healthz`)).ok; } catch { return false; } });
    }
    const call = async (port, path, token, method = 'GET', body) => {
      const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') }, body: body && JSON.stringify(body) });
      return { status: r.status, data: await r.json() };
    };
    const register = async name => (await call(ports[0], 'register', '', 'POST', { username: name, email: `${name}@test.invalid`, password: 'password123' })).data.token;
    const owner = await register('owner'), editor = await register('editor');
    const ws = (await call(ports[0], 'workspaces', owner, 'POST', { name: 'Test' })).data.id;
    await call(ports[0], `workspaces/${ws}/members`, owner, 'POST', { email: 'editor@test.invalid', role: 'editor' });
    const board = (await call(ports[0], `workspaces/${ws}/boards`, owner, 'POST', { name: 'Test' })).data.board_id;
    const another = (await call(ports[0], `workspaces/${ws}/boards`, owner, 'POST', { name: 'Other' })).data.board_id;
    const listing = (await call(ports[0], 'workspaces', owner)).data;
    assert.equal(listing.deletionAvailable, true);
    assert.equal(listing.workspaces[0].role, 'owner');
    assert.equal((await call(ports[1], `boards/${board}`, editor, 'DELETE')).status, 403);
    assert.equal((await call(ports[1], `workspaces/${ws}`, editor, 'DELETE')).status, 403);
    assert.equal((await call(ports[1], `boards/${another}`, owner, 'DELETE')).status, 200);
    assert.equal(await db.collection('boards').countDocuments({ _id: another }), 0);
    const token = (await call(ports[0], `boards/${board}/open`, owner, 'POST', {})).data.token;
    const closed = [false, false];
    for (const [i, port] of ports.entries()) {
      const doc = new Y.Doc();
      let synced = false;
      const provider = new HocuspocusProvider({ url: `ws://127.0.0.1:${port}/ws`, name: board, token, document: doc, WebSocketPolyfill: WebSocket, onSynced: () => { synced = true; }, onDisconnect: () => { if (synced) closed[i] = true; } });
      providers.push({ provider, doc });
      await waitFor(() => synced);
      doc.getMap('objects').set('test-' + i, new Y.Map([['type', 'rect'], ['x', i], ['y', 0], ['w', 20], ['h', 20], ['text', 'test']]));
    }
    assert.equal((await call(ports[0], `workspaces/${ws}`, owner, 'DELETE')).status, 200);
    await waitFor(() => closed.every(Boolean));
    await sleep(1800);
    for (const name of ['versions', 'comments', 'jobs']) assert.equal(await db.collection(name).countDocuments({ board }), 0);
    assert.equal(await db.collection('updates').countDocuments({ doc: board }), 0);
    assert.equal(await db.collection('snapshots').countDocuments({ _id: board }), 0);
    assert.equal(await db.collection('boards').countDocuments({ _id: board }), 0);
    assert.equal((await call(ports[1], `boards/${board}/objects`, token)).status, 404);
  } finally {
    for (const { provider, doc } of providers) { provider.destroy(); provider.configuration.websocketProvider.destroy(); doc.destroy(); }
    for (const child of children) if (child.exitCode === null) child.kill();
    await Promise.all(children.map(child => child.exitCode !== null ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve))));
    try { await db.dropDatabase(); } finally { await mongo.close(); }
  }
});
