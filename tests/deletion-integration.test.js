import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';
import { BoardNotFound, lifecycle } from '../lifecycle.js';

test('owner deletion fences concurrent writes and removes associated records', { skip: !process.env.TEST_MONGO_URI, timeout: 60000 }, async () => {
  const client = await new MongoClient(process.env.TEST_MONGO_URI).connect();
  const db = client.db('mt_' + crypto.randomUUID().replaceAll('-', ''));
  const col = name => db.collection(name), life = lifecycle(client, db, { enabled: true });
  const owner = { uid: 'owner', email: 'owner@example.test' }, editor = { uid: 'editor', email: 'editor@example.test' };
  try {
    const unrelated = { _id: 'workspace', board: 'other', value: 'preserve' };
    await col('other_project_data').insertOne(unrelated);
    await col('workspaces').insertOne({ _id: 'workspace', members: [{ email: owner.email, role: 'owner' }, { email: editor.email, role: 'editor' }] });
    await col('boards').insertMany([{ _id: 'board', ws: 'workspace' }, { _id: 'other', ws: 'workspace' }]);
    for (const name of ['versions', 'comments', 'jobs']) await col(name).insertOne({ board: 'other' });
    await col('snapshots').insertOne({ _id: 'other' });
    await col('updates').insertOne({ doc: 'other' });
    assert.equal(await life.deleteBoard('board', editor), 'forbidden');
    assert.equal(await life.deleteWorkspace('workspace', editor), 'forbidden');
    assert.equal(await col('boards').countDocuments({ ws: 'workspace' }), 2);

    let release, locked;
    const entered = new Promise(resolve => { locked = resolve; });
    const wait = new Promise(resolve => { release = resolve; });
    const writer = life.boardWrite('board', async session => {
      await col('comments').insertOne({ board: 'board', text: 'in flight' }, { session });
      locked();
      await wait;
    });
    await entered;
    const deletion = life.deleteWorkspace('workspace', owner);
    await new Promise(resolve => setTimeout(resolve, 200));
    release();
    await writer;
    assert.deepEqual((await deletion).map(board => board.id).sort(), ['board', 'other']);
    await assert.rejects(life.boardWrite('board', session => col('updates').insertOne({ doc: 'board' }, { session })), BoardNotFound);
    assert.equal(await col('workspaces').countDocuments({ _id: 'workspace' }), 0);
    assert.equal(await col('boards').countDocuments({ ws: 'workspace' }), 0);
    for (const name of ['versions', 'comments', 'jobs']) assert.equal(await col(name).countDocuments({ board: { $in: ['board', 'other'] } }), 0);
    assert.equal(await col('updates').countDocuments({ doc: { $in: ['board', 'other'] } }), 0);
    assert.equal(await col('snapshots').countDocuments({ _id: 'other' }), 0);

    await col('workspaces').insertOne({ _id: 'second', members: [{ email: owner.email, role: 'owner' }] });
    let releaseCreation, creationLocked;
    const creationEntered = new Promise(resolve => { creationLocked = resolve; });
    const waitCreation = new Promise(resolve => { releaseCreation = resolve; });
    const creation = life.transaction(async session => {
      await col('workspaces').updateOne({ _id: 'second' }, { $inc: { writeFence: 1 } }, { session });
      await col('boards').insertOne({ _id: 'created-in-flight', ws: 'second' }, { session });
      creationLocked();
      await waitCreation;
    });
    await creationEntered;
    const deletingWorkspace = life.deleteWorkspace('second', owner);
    await new Promise(resolve => setTimeout(resolve, 200));
    releaseCreation();
    await creation;
    assert.deepEqual((await deletingWorkspace).map(board => board.id), ['created-in-flight']);
    assert.equal(await col('boards').countDocuments({ _id: 'created-in-flight' }), 0);
    assert.deepEqual(await col('other_project_data').findOne({ _id: unrelated._id }), unrelated);
  } finally {
    try { await db.dropDatabase(); }
    finally { await client.close(); }
  }
});
