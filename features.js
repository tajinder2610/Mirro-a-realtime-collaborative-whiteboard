import crypto from 'node:crypto';
import * as Y from 'yjs';
import { ObjectId } from 'mongodb';

export default function features({ app, col, auth, wrap, withDoc, sign, writers, all, life, disconnect, cleanupJobs }) {
  const account = (req, res, next) => req.u.uid ? next() : res.status(403).json({ error: 'account token required' });
  const acc = [auth(), account];
  const deny = (res, code = 403, error = 'forbidden') => res.status(code).json({ error });
  const str = (v, n) => typeof v === 'string' && v.trim() && v.length <= n;
  const email = req => req.u.email || req.u.name;
  const member = async req => {
    const ws = await col('workspaces').findOne({ _id: req.params.ws });
    return { ws, role: ws?.members.find(m => m.email === email(req))?.role };
  };
  const deleted = async (res, boards) => {
    boards.forEach(board => disconnect(board.id));
    const failures = await cleanupJobs(boards.flatMap(board => board.jobs));
    res.json(failures.length ? { ok: true, warning: 'Some queued jobs could not be removed immediately; they will be discarded by an updated worker.' } : { ok: true });
  };

  app.get('/api/workspaces', acc, wrap(async (req, res) => {
    const list = await col('workspaces').find({ 'members.email': email(req) }).toArray();
    for (const w of list) {
      w.role = w.members.find(m => m.email === email(req)).role;
      w.boards = await col('boards').find({ ws: w._id }).toArray();
    }
    res.json({ workspaces: list, deletionAvailable: !!life?.enabled });
  }));
  app.post('/api/workspaces', acc, wrap(async (req, res) => {
    if (!str(req.body.name, 60)) return deny(res, 400, 'name required');
    const _id = crypto.randomUUID();
    await col('workspaces').insertOne({ _id, name: req.body.name, members: [{ email: email(req), role: 'owner' }] });
    res.json({ id: _id });
  }));
  app.post('/api/workspaces/:ws/members', acc, wrap(async (req, res) => {
    const { email, role } = req.body;
    if ((await member(req)).role !== 'owner') return deny(res);
    if (!str(email, 100) || !['editor', 'commenter', 'viewer'].includes(role)) return deny(res, 400, 'invalid member');
    const r = await col('workspaces').updateOne({ _id: req.params.ws, 'members.email': { $ne: email.toLowerCase() } }, { $push: { members: { email: email.toLowerCase(), role } } });
    r.modifiedCount ? res.json({ ok: true }) : deny(res, 409, 'already a member');
  }));
  app.post('/api/workspaces/:ws/boards', acc, wrap(async (req, res) => {
    if (!str(req.body.name, 60)) return deny(res, 400, 'name required');
    const _id = crypto.randomUUID();
    const created = await life.transaction(async session => {
      const workspace = await col('workspaces').updateOne({ _id: req.params.ws, members: { $elemMatch: { email: email(req), role: { $in: writers } } } }, { $inc: { writeFence: 1 } }, { session });
      if (!workspace.matchedCount) return false;
      await col('boards').insertOne({ _id, ws: req.params.ws, name: req.body.name, at: new Date() }, { session });
      return true;
    });
    if (!created) return deny(res);
    res.json({ board_id: _id });
  }));
  app.delete('/api/workspaces/:ws', acc, wrap(async (req, res) => {
    if (!life.enabled) return deny(res, 503, 'deletion is not enabled on this server');
    const result = await life.deleteWorkspace(req.params.ws, req.u);
    if (result === 'missing') return deny(res, 404, 'not found');
    if (result === 'forbidden') return deny(res);
    await deleted(res, result);
  }));
  app.delete('/api/boards/:id', acc, wrap(async (req, res) => {
    if (!life.enabled) return deny(res, 503, 'deletion is not enabled on this server');
    const result = await life.deleteBoard(req.params.id, req.u);
    if (result === 'missing') return deny(res, 404, 'not found');
    if (result === 'forbidden') return deny(res);
    await deleted(res, [result]);
  }));
  app.post('/api/boards/:id/open', acc, wrap(async (req, res) => {
    const b = await col('boards').findOne({ _id: req.params.id });
    const role = b?.ws ? (await col('workspaces').findOne({ _id: b.ws }))?.members.find(m => m.email === email(req))?.role : b?.owner === req.u.uid && 'owner';
    role ? res.json({ token: sign({ b: b._id, role, name: req.u.name }) }) : deny(res);
  }));

  app.get('/api/boards/:id/comments', auth(all), wrap(async (req, res) => {
    res.json({ comments: await col('comments').find({ board: req.params.id }).sort({ _id: 1 }).toArray() });
  }));
  app.post('/api/boards/:id/comments', auth([...writers, 'commenter']), wrap(async (req, res) => {
    const { oid, text, parent = null } = req.body;
    if (!str(text, 2000) || !str(oid, 64)) return deny(res, 400, 'invalid comment');
    const mentions = [...text.matchAll(/@([\w.+-]+(?:@[\w.-]+)?)/g)].map(m => m[1]);
    await life.boardWrite(req.params.id, session => col('comments').insertOne({ board: req.params.id, oid, parent: parent && String(parent), text, by: req.u.name, mentions }, { session }));
    res.status(201).json({ mentions });
  }));

  const snapshot = board => withDoc(board, m => m.toJSON()).then(objects => life.boardWrite(board, session => col('versions').insertOne({ board, objects, at: new Date() }, { session })));
  app.get('/api/boards/:id/versions', auth(all), wrap(async (req, res) => {
    res.json({ versions: await col('versions').find({ board: req.params.id }, { projection: { objects: 0 } }).sort({ at: -1 }).limit(20).toArray() });
  }));
  app.post('/api/boards/:id/versions', auth(writers), wrap(async (req, res) => {
    res.json({ id: (await snapshot(req.params.id)).insertedId });
  }));
  app.post('/api/boards/:id/versions/:v/restore', auth(writers), wrap(async (req, res) => {
    const v = ObjectId.isValid(req.params.v) && await col('versions').findOne({ _id: new ObjectId(req.params.v), board: req.params.id });
    if (!v) return deny(res, 404, 'not found');
    await snapshot(req.params.id);
    await withDoc(req.params.id, m => {
      m.clear();
      for (const [id, o] of Object.entries(v.objects)) m.set(id, new Y.Map(Object.entries(o)));
    });
    res.json({ ok: true });
  }));
  app.post('/api/boards/:id/name', auth(all), (req, res) => {
    if (!str(req.body.name, 40)) return deny(res, 400, 'name required');
    res.json({ token: sign({ b: req.params.id, role: req.u.role, name: req.body.name.trim() }) });
  });

}
