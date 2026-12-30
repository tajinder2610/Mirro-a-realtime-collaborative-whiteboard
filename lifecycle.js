export class BoardNotFound extends Error {
  constructor() { super('board not found'); }
}

export function lifecycle(client, db, { transactions = true, enabled = false } = {}) {
  const col = name => db.collection(name);
  const transaction = async fn => {
    if (!transactions) return fn(undefined);
    const session = client.startSession();
    try { return await session.withTransaction(() => fn(session)); }
    finally { await session.endSession(); }
  };
  const boardWrite = (id, fn) => transaction(async session => {
    const result = await col('boards').updateOne({ _id: id }, { $inc: { writeFence: 1 } }, { session });
    if (!result.matchedCount) throw new BoardNotFound();
    return fn(session);
  });
  const clearBoard = async (id, session) => {
    const jobs = await col('jobs').find({ board: id }, { session, projection: { _id: 1 } }).toArray();
    await col('boards').deleteOne({ _id: id }, { session });
    await col('updates').deleteMany({ doc: id }, { session });
    await col('snapshots').deleteMany({ _id: id }, { session });
    for (const name of ['versions', 'comments', 'jobs']) await col(name).deleteMany({ board: id }, { session });
    return { id, jobs: jobs.map(job => job._id) };
  };
  const deleteBoard = (id, user) => transaction(async session => {
    const board = await col('boards').findOne({ _id: id }, { session });
    if (!board) return 'missing';
    const ws = board.ws && await col('workspaces').findOne({ _id: board.ws }, { session });
    if (board.ws ? !ws?.members.some(m => m.email === (user.email || user.name) && m.role === 'owner') : board.owner !== user.uid) return 'forbidden';
    return clearBoard(id, session);
  });
  const deleteWorkspace = (id, user) => transaction(async session => {
    const ws = await col('workspaces').findOne({ _id: id }, { session });
    if (!ws) return 'missing';
    if (!ws.members.some(m => m.email === (user.email || user.name) && m.role === 'owner')) return 'forbidden';
    await col('workspaces').deleteOne({ _id: id }, { session });
    const boards = await col('boards').find({ ws: id }, { session }).toArray();
    const deleted = [];
    for (const board of boards) deleted.push(await clearBoard(board._id, session));
    return deleted;
  });
  return { transaction, boardWrite, deleteBoard, deleteWorkspace, enabled: enabled && transactions };
}
