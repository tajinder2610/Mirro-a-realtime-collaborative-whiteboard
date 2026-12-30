const accountKey = 'mirro-account';
const boardPrefix = 'mirro-board-';
const loggedOutKey = 'mirro-logged-out';

export function claims(token) {
  try {
    const data = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(data))));
  } catch {
    return {};
  }
}

export const accountToken = () => sessionStorage.getItem(accountKey);
export const boardToken = id => sessionStorage.getItem(boardPrefix + id);

export function login(token) {
  sessionStorage.setItem(accountKey, token);
  sessionStorage.removeItem(loggedOutKey);
  location.assign('#home');
}

export function openBoard(id, token) {
  sessionStorage.setItem(boardPrefix + id, token);
  location.assign('#board=' + encodeURIComponent(id));
}

export function logout() {
  for (const key of Object.keys(sessionStorage)) {
    if (key === accountKey || key.startsWith(boardPrefix)) sessionStorage.removeItem(key);
  }
  sessionStorage.setItem(loggedOutKey, '1');
  history.replaceState(null, '', location.pathname + location.search + '#login');
  location.reload();
}

export function importLegacyLink(q) {
  const home = q.get('home'), id = q.get('board'), token = q.get('token');
  if (!sessionStorage.getItem(loggedOutKey)) {
    if (home) sessionStorage.setItem(accountKey, home);
    if (id && token) sessionStorage.setItem(boardPrefix + id, token);
  }
  if (home || token) history.replaceState(null, '', location.pathname + location.search + (id ? '#board=' + encodeURIComponent(id) : '#home'));
}
