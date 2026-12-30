import test from 'node:test';
import assert from 'node:assert/strict';
import { accountClaims, registrationValid } from '../account.js';
import { commentThreads } from '../client/comments.js';
import { connectorPoints, textLines } from '../client/geometry.js';
import { toSvg } from '../client/svg.js';
import { BOARD_BACKGROUND, BOARD_STROKE, CONNECTOR_COLOR, DARK_TEXT, LIGHT_TEXT } from '../client/board-theme.js';
import features from '../features.js';

test('registration requires a username and legacy accounts retain email display names', () => {
  const body = { email: 'user@example.com', password: 'password123' };
  assert.equal(registrationValid(body), false);
  assert.equal(registrationValid({ ...body, username: '  ' }), false);
  assert.equal(registrationValid({ ...body, username: 'User' }), true);
  assert.equal(accountClaims({ _id: 1, email: body.email }).name, body.email);
  assert.equal(accountClaims({ _id: 1, email: body.email, username: 'User' }).name, 'User');
});

test('workspace membership uses email and returns each account role', async () => {
  const routes = new Map(), app = {};
  for (const method of ['get', 'post', 'delete']) app[method] = (path, ...handlers) => routes.set(method + path, handlers.at(-1));
  const workspaces = [{ _id: 'w', members: [{ email: 'u@example.com', role: 'editor' }] }];
  const col = name => ({
    find: filter => ({ toArray: async () => name === 'workspaces' ? workspaces.filter(w => w.members.some(m => m.email === filter['members.email'])) : [] }),
    findOne: async filter => name === 'boards' ? { _id: filter._id, ws: 'w' } : workspaces.find(w => w._id === filter._id)
  });
  features({ app, col, auth: () => () => {}, wrap: f => f, sign: x => x, writers: ['owner', 'editor'], all: [] });
  const invoke = async (route, req) => {
    let result, status = 200;
    await routes.get(route)(req, { status: s => { status = s; return { json: x => { result = x; } }; }, json: x => { result = x; } });
    return { status, result };
  };
  const user = { uid: '1', email: 'u@example.com', name: 'Display' };
  assert.equal((await invoke('get/api/workspaces', { u: user })).result.workspaces[0].role, 'editor');
  assert.equal((await invoke('post/api/boards/:id/open', { u: user, params: { id: 'b' } })).result.token.role, 'editor');
  assert.equal((await invoke('post/api/boards/:id/open', { u: { uid: '2', name: 'other@example.com' }, params: { id: 'b' } })).status, 403);
  assert.equal((await invoke('get/api/workspaces', { u: { uid: '1', name: 'u@example.com' } })).result.workspaces[0].role, 'editor');
});

test('connector geometry preserves points and attached target edges', () => {
  assert.deepEqual(connectorPoints({ x: 10, y: 20, w: -3, h: 5 }, new Map()), [10, 20, 7, 25]);
  const shapes = new Map([['a', { x: 0, y: 0, w: 20, h: 20 }], ['b', { x: 100, y: 0, w: 20, h: 20 }]]);
  assert.deepEqual(connectorPoints({ from: 'a', to: 'b' }, shapes), [10, 10, 100, 10]);
  assert.equal(connectorPoints({ from: 'a', to: 'missing' }, shapes), null);
});

test('visible text fits and truncates without mutating its source', () => {
  const measure = s => [...s].length * 10, text = 'abcdefghijklmno';
  const lines = textLines(text, 66, 64, measure);
  assert.deepEqual(lines, ['abcde', 'fg...']);
  assert.ok(lines.every(line => measure(line) <= 50));
  assert.equal(text, 'abcdefghijklmno');
  assert.deepEqual(textLines('wide', 20, 50, measure), ['']);
  assert.deepEqual(textLines('text', 100, 20, measure), []);
});

test('exports retain dark canvas colors, white shapes and bounded text', () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({ measureText: text => ({ width: [...text].length * 10 }) }) }) };
  const { svg } = toSvg([
    ['a', { type: 'rect', x: 0, y: 0, w: 66, h: 64, text: 'abcdefghijklmno' }],
    ['b', { type: 'ellipse', x: 100, y: 0, w: 66, h: 64, text: '' }],
    ['c', { type: 'connector', from: 'a', to: 'b' }],
    ['d', { type: 'frame', x: 200, y: 0, w: 100, h: 64, text: 'Frame' }]
  ]);
  assert.ok(svg.includes(`fill="${BOARD_BACKGROUND}"`));
  assert.ok(svg.includes(`fill="#fff" stroke="${BOARD_STROKE}"`));
  assert.ok(svg.includes(`stroke="${CONNECTOR_COLOR}"`));
  assert.ok(svg.includes(`fill="${DARK_TEXT}"`));
  assert.ok(svg.includes(`fill="${LIGHT_TEXT}"`));
  assert.match(svg, /text-anchor="middle"/);
  assert.match(svg, /fg\.\.\./);
  assert.match(svg, /x1="33" y1="32" x2="100" y2="32"/);
});

test('nested and invalid comment parents never hide comments', () => {
  const input = [
    { _id: 'a', parent: null }, { _id: 'b', parent: 'a' }, { _id: 'c', parent: 'b' },
    { _id: 'orphan', parent: 'missing' }, { _id: 'x', parent: 'y' }, { _id: 'y', parent: 'x' }
  ];
  const roots = commentThreads(input), a = roots.find(n => n.comment._id === 'a');
  assert.equal(a.replies[0].replies[0].comment._id, 'c');
  const collect = nodes => nodes.flatMap(n => [n.comment._id, ...collect(n.replies)]);
  assert.deepEqual(collect(roots).sort(), input.map(c => c._id).sort());
});
