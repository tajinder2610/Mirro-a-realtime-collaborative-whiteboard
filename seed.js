// Creates the test logins, a workspace and a board. Usage: BASE=https://your-app npm run seed
const BASE = process.env.BASE || 'http://localhost:3000';
const call = async (path, body, token) => {
  const r = await fetch(BASE + '/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) });
  return { status: r.status, ...await r.json() };
};
const account = async email => {
  const body = { email, username: email.split('@')[0], password: 'mirro-demo-123' };
  const r = await call('register', body);
  return (r.status === 409 ? await call('login', body) : r).token;
};
const owner = await account('owner@mirro.test');
await account('editor@mirro.test');
if (!(await call('workspaces', null, owner)).workspaces.length) {
  const { id } = await call('workspaces', { name: 'Demo' }, owner);
  await call(`workspaces/${id}/members`, { email: 'editor@mirro.test', role: 'editor' }, owner);
  await call(`workspaces/${id}/boards`, { name: 'Retro' }, owner);
}
console.log('Seeded owner@mirro.test and editor@mirro.test');
