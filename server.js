import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import * as Y from 'yjs';
import { MongoClient, ObjectId, Binary } from 'mongodb';
import { WebSocketServer } from 'ws';
import { Server } from '@hocuspocus/server';
import { Redis } from '@hocuspocus/extension-redis';
import ai from './ai.js';
import features from './features.js';

const { MONGODB_URI, JWT_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error('MONGODB_URI and JWT_SECRET are required');
const db = (await new MongoClient(MONGODB_URI).connect()).db();
const col = n => db.collection(n);
await col('users').createIndex({ email: 1 }, { unique: true });
await col('updates').createIndex({ doc: 1, _id: 1 });

const sign = p => jwt.sign(p, JWT_SECRET, { expiresIn: '7d' });
const verify = t => jwt.verify(t, JWT_SECRET, { algorithms: ['HS256'] });
const canWrite = r => r === 'owner' || r === 'editor';

let pending = [];
async function flush() {
  const batch = pending; pending = [];
  if (batch.length) await col('updates').insertMany(batch).catch(e => { pending = batch.concat(pending); console.error(e.message); });
}
setInterval(flush, 1000);

const redis = process.env.REDIS_URL && new URL(process.env.REDIS_URL);
const hp = Server.configure({
  quiet: true,
  extensions: redis ? [new Redis({ host: redis.hostname, port: Number(redis.port || 6379), options: { username: redis.username || undefined, password: decodeURIComponent(redis.password) || undefined, tls: redis.protocol === 'rediss:' ? {} : undefined } })] : [],
  async onAuthenticate({ token, documentName, connection }) {
    const u = verify(token);
    if (u.b !== documentName) throw new Error('forbidden');
    if (!canWrite(u.role)) connection.readOnly = true;
    return { user: u };
  },
  async onLoadDocument({ documentName, document }) {
    const snap = await col('snapshots').findOne({ _id: documentName });
    if (snap) Y.applyUpdate(document, snap.data.buffer);
    for await (const u of col('updates').find({ doc: documentName }).sort({ _id: 1 })) Y.applyUpdate(document, u.data.buffer);
  },
  async onChange({ documentName, update }) { pending.push({ _id: new ObjectId(), doc: documentName, data: new Binary(update) }); },
  async onStoreDocument({ documentName, document }) {
    await flush();
    const cut = ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 10);
    const data = new Binary(Y.encodeStateAsUpdate(document));
    await col('snapshots').updateOne({ _id: documentName }, { $set: { data, at: new Date() } }, { upsert: true });
    const last = await col('versions').findOne({ board: documentName }, { sort: { at: -1 } });
    if (!last || Date.now() - last.at > 300000) await col('versions').insertOne({ board: documentName, objects: document.getMap('objects').toJSON(), at: new Date() });
    await col('updates').deleteMany({ doc: documentName, _id: { $lt: cut } });
  }
});

const app = express();
const frontendUrl = process.env.FRONTEND_URL;
const allowedOrigins = frontendUrl ? frontendUrl.split(',').map(origin => origin.trim()).filter(Boolean) : [];
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '100kb' }));
app.get('/healthz', (_req, res) => res.sendStatus(200));
const wrap = f => (req, res) => f(req, res).catch(e => { console.error(e.message); res.status(500).json({ error: 'server error' }); });
const auth = roles => (req, res, next) => {
  try { req.u = verify((req.headers.authorization || '').slice(7)); }
  catch { return res.status(401).json({ error: 'unauthorized' }); }
  if (roles && (req.u.b !== req.params.id || !roles.includes(req.u.role))) return res.status(403).json({ error: 'forbidden' });
  next();
};
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32);
const creds = b => typeof b?.email === 'string' && typeof b?.password === 'string' && b.password.length >= 8;

app.post('/api/register', wrap(async (req, res) => {
  if (!creds(req.body)) return res.status(400).json({ error: 'email and password (8+ characters) required' });
  const email = req.body.email.toLowerCase(), salt = crypto.randomBytes(16);
  try {
    const r = await col('users').insertOne({ email, salt: salt.toString('hex'), hash: hash(req.body.password, salt).toString('hex') });
    res.json({ token: sign({ uid: String(r.insertedId), name: email }) });
  } catch (e) { if (e.code !== 11000) throw e; res.status(409).json({ error: 'email already registered' }); }
}));
app.post('/api/login', wrap(async (req, res) => {
  const u = creds(req.body) && await col('users').findOne({ email: req.body.email.toLowerCase() });
  if (!u || !crypto.timingSafeEqual(hash(req.body.password, Buffer.from(u.salt, 'hex')), Buffer.from(u.hash, 'hex'))) return res.status(401).json({ error: 'invalid credentials' });
  res.json({ token: sign({ uid: String(u._id), name: u.email }) });
}));

async function newBoard(owner) {
  const _id = crypto.randomUUID();
  await col('boards').insertOne({ _id, owner, at: new Date() });
  return _id;
}
app.post('/api/boards', auth(), wrap(async (req, res) => {
  if (!req.u.uid) return res.status(403).json({ error: 'account token required' });
  const b = await newBoard(req.u.uid);
  res.json({ board_id: b, token: sign({ b, role: 'owner', name: req.u.name }) });
}));
app.post('/api/boards/:id/share', auth(['owner']), (req, res) => {
  const { role } = req.body;
  if (!['editor', 'commenter', 'viewer'].includes(role)) return res.status(400).json({ error: 'bad role' });
  res.json({ token: sign({ b: req.params.id, role, name: 'guest-' + role }) });
});

if (process.env.ENABLE_EVAL_HOOKS === 'true') app.post('/api/eval/session', wrap(async (req, res) => {
  const b = await newBoard('eval'), out = { board_id: b };
  for (const role of ['owner', 'editor', 'commenter', 'viewer']) {
    const email = `${role}-${b.slice(0, 8)}@eval.local`;
    await col('users').insertOne({ email });
    out[role + '_token'] = sign({ b, role, name: email });
  }
  res.json(out);
}));

async function withDoc(id, fn) {
  const c = await hp.openDirectConnection(id, {});
  try { let out; await c.transact(d => { out = fn(d.getMap('objects')); }); return out; }
  finally { await c.disconnect(); }
}
const TYPES = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame'];
function clean(body) {
  const o = {};
  for (const [k, v] of Object.entries(body || {})) {
    if ((k === 'type' && TYPES.includes(v)) || (['x', 'y', 'w', 'h'].includes(k) && Number.isFinite(v)) || (k === 'text' && typeof v === 'string')) o[k] = v;
    else return null;
  }
  return o;
}
const all = ['owner', 'editor', 'commenter', 'viewer'], writers = ['owner', 'editor'];
app.get('/api/boards/:id/objects', auth(all), wrap(async (req, res) => {
  res.json({ objects: await withDoc(req.params.id, m => Object.entries(m.toJSON()).map(([id, o]) => ({ id, ...o }))) });
}));
app.post('/api/boards/:id/objects', auth(writers), wrap(async (req, res) => {
  const o = clean(req.body);
  if (!o?.type) return res.status(400).json({ error: 'invalid object' });
  const id = crypto.randomUUID();
  await withDoc(req.params.id, m => m.set(id, new Y.Map(Object.entries({ x: 0, y: 0, w: 160, h: 120, text: '', ...o }))));
  res.status(201).json({ id });
}));
app.patch('/api/boards/:id/objects/:oid', auth(writers), wrap(async (req, res) => {
  const o = clean(req.body);
  if (!o) return res.status(400).json({ error: 'invalid fields' });
  const found = await withDoc(req.params.id, m => {
    const t = m.get(req.params.oid);
    if (t) for (const [k, v] of Object.entries(o)) t.set(k, v);
    return !!t;
  });
  res.status(found ? 200 : 404).json(found ? { id: req.params.oid } : { error: 'not found' });
}));

features({ app, col, auth, wrap, withDoc, sign, writers, all });
ai({ app, col, auth, wrap, withDoc, writers, all });
app.use(express.static('client/dist'));
const server = http.createServer(app), wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (allowedOrigins.length && !allowedOrigins.includes(req.headers.origin)) return socket.destroy();
  if (!req.url.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => hp.handleConnection(ws, req));
});
server.listen(PORT, () => console.log('Mirro on ' + PORT));
