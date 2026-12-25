import jwt from 'jsonwebtoken';
import WebSocket from 'ws';
import * as Y from 'yjs';
import IORedis from 'ioredis';
import { Worker } from 'bullmq';
import { MongoClient } from 'mongodb';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { makeRunner } from './ai.js';

const { MONGODB_URI, JWT_SECRET, REDIS_URL, SYNC_URL = 'ws://localhost:3000/ws' } = process.env;
if (!MONGODB_URI || !JWT_SECRET || !REDIS_URL) throw new Error('MONGODB_URI, JWT_SECRET and REDIS_URL are required');
const db = (await new MongoClient(MONGODB_URI).connect()).db();

async function withDoc(board, fn) {
  const doc = new Y.Doc();
  const token = jwt.sign({ b: board, role: 'editor', name: 'AI' }, JWT_SECRET, { expiresIn: '5m' });
  let provider;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('sync server unreachable')), 15000);
      provider = new HocuspocusProvider({ url: SYNC_URL, name: board, token, document: doc, WebSocketPolyfill: WebSocket, onSynced: () => { clearTimeout(timer); resolve(); } });
    });
    let out;
    doc.transact(() => { out = fn(doc.getMap('objects')); });
    for (let i = 0; provider.unsyncedChanges > 0; i++) {
      if (i > 100) throw new Error('edit was not saved');
      await new Promise(r => setTimeout(r, 100));
    }
    return out;
  } finally { provider.destroy(); doc.destroy(); }
}

const run = makeRunner({ col: n => db.collection(n), withDoc });
new Worker('ai', j => run(j.data), { connection: new IORedis(REDIS_URL, { maxRetriesPerRequest: null }) });
console.log('AI worker ready');
