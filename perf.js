// Seeds a 2,000-object board and prints its link.
import * as Y from 'yjs';
import WebSocket from 'ws';
import { HocuspocusProvider } from '@hocuspocus/provider';
const BASE = process.env.BASE || 'http://localhost:3000';
const s = await (await fetch(BASE + '/api/eval/session', { method: 'POST' })).json();
const doc = new Y.Doc();
const p = new HocuspocusProvider({ url: BASE.replace(/^http/, 'ws') + '/ws', name: s.board_id, token: s.owner_token, document: doc, WebSocketPolyfill: WebSocket, onSynced: () => {
  doc.transact(() => { for (let i = 0; i < 2000; i++) doc.getMap('objects').set('o' + i, new Y.Map(Object.entries({ type: 'sticky', x: (i % 50) * 180, y: Math.floor(i / 50) * 140, w: 160, h: 120, text: 'note ' + i }))); });
  setTimeout(() => { console.log(`${BASE}/#board=${s.board_id}&token=${s.owner_token}`); process.exit(); }, 3000);
} });
