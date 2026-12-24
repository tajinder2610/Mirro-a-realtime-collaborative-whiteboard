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

const app = express();
app.use(express.json({ limit: '100kb' }));
const wrap = f => (req, res) => f(req, res).catch(e => { console.error(e.message); res.status(500).json({ error: 'server error' }); });
const auth = roles => (req, res, next) => {
  try { req.u = verify((req.headers.authorization || '').slice(7)); }
  catch { return res.status(401).json({ error: 'unauthorized' }); }
  if (roles && (req.u.b !== req.params.id || !roles.includes(req.u.role))) return res.status(403).json({ error: 'forbidden' });
  next();
};
app.use(express.static('client/dist'));
app.listen(PORT, () => console.log('Mirro on ' + PORT));
