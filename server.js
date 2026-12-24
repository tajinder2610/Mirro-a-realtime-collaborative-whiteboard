import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import * as Y from 'yjs';
import { MongoClient, ObjectId, Binary } from 'mongodb';
import { WebSocketServer } from 'ws';
import { Server } from '@hocuspocus/server';

const { MONGODB_URI, JWT_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error('MONGODB_URI and JWT_SECRET are required');
const db = (await new MongoClient(MONGODB_URI).connect()).db();
const col = n => db.collection(n);
await col('users').createIndex({ email: 1 }, { unique: true });
await col('updates').createIndex({ doc: 1, _id: 1 });

const sign = p => jwt.sign(p, JWT_SECRET, { expiresIn: '7d' });
const verify = t => jwt.verify(t, JWT_SECRET, { algorithms: ['HS256'] });
const canWrite = r => r === 'owner' || r === 'editor';

const hp = Server.configure({
  quiet: true,
  async onAuthenticate({ token, documentName, connection }) {
    const u = verify(token);
    if (u.b !== documentName) throw new Error('forbidden');
    if (!canWrite(u.role)) connection.readOnly = true;
    return { user: u };
  }
});

const app = express();
app.use(express.json({ limit: '100kb' }));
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

app.use(express.static('client/dist'));
const server = http.createServer(app), wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => hp.handleConnection(ws, req));
});
server.listen(PORT, () => console.log('Mirro on ' + PORT));
