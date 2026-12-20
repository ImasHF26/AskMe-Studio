// Gestion des utilisateurs et des rôles (voir scripts/e2e/README.md).
// Usage : ADMIN_EMAIL=admin@askme.local ADMIN_PASSWORD=<mot de passe affiché dans les logs> node scripts/e2e/users.e2e.mjs
const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@askme.local', password: process.env.ADMIN_PASSWORD || '' };
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const call = async (method, path, body, token) => {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
};
const stamp = Date.now();

const login = await call('POST', '/auth/login', ADMIN);
check('connexion du compte Admin injecté au démarrage', login.status === 201 && login.data?.user?.role === 'Admin', `HTTP ${login.status}`);
const admin = login.data;

const list = await call('GET', '/users', null, admin.accessToken);
check('liste des utilisateurs (Admin)', list.status === 200 && Array.isArray(list.data), `${list.data?.length} compte(s)`);

const email = `sara${stamp}@askme.test`;
const created = await call('POST', '/users', { email, fullName: 'Sara', password: 'Password123!', role: 'Viewer' }, admin.accessToken);
check('création d’un compte Viewer', created.status === 201 && created.data?.role === 'Viewer', `HTTP ${created.status}`);
check('email en double → 409', (await call('POST', '/users', { email, fullName: 'X', password: 'Password123!', role: 'Viewer' }, admin.accessToken)).status === 409);
check('rôle inconnu → 400', (await call('POST', '/users', { email: `x${stamp}@askme.test`, fullName: 'X', password: 'Password123!', role: 'Root' }, admin.accessToken)).status === 400);

const sara = (await call('POST', '/auth/login', { email, password: 'Password123!' })).data;
check('le Viewer n’a pas accès à la gestion des utilisateurs (403)', (await call('GET', '/users', null, sara.accessToken)).status === 403);

// Promotion : l'ancien jeton (rôle Viewer) est coupé, une nouvelle connexion porte le nouveau rôle.
await new Promise((resolve) => setTimeout(resolve, 1100)); // précision JWT = 1 s
const promoted = await call('PATCH', `/users/${created.data.id}`, { role: 'Analyst' }, admin.accessToken);
check('promotion Viewer → Analyst', promoted.status === 200 && promoted.data?.role === 'Analyst');
check('ancien jeton refusé après changement de rôle (401)', (await call('GET', '/auth/me', null, sara.accessToken)).status === 401);
check('ancien refresh token révoqué', (await call('POST', '/auth/refresh', { refreshToken: sara.refreshToken })).status === 401);
const relog = await call('POST', '/auth/login', { email, password: 'Password123!' });
check('nouvelle session avec le nouveau rôle', relog.data?.user?.role === 'Analyst');

await call('PATCH', `/users/${created.data.id}`, { isActive: false }, admin.accessToken);
const blocked = await call('POST', '/auth/login', { email, password: 'Password123!' });
check('compte désactivé : connexion refusée', blocked.status === 401, blocked.data?.message);
await call('PATCH', `/users/${created.data.id}`, { isActive: true }, admin.accessToken);

await call('POST', `/users/${created.data.id}/reset-password`, { password: 'NouveauMdp2026!' }, admin.accessToken);
check('mot de passe réinitialisé : ancien refusé', (await call('POST', '/auth/login', { email, password: 'Password123!' })).status === 401);
check('mot de passe réinitialisé : nouveau accepté', (await call('POST', '/auth/login', { email, password: 'NouveauMdp2026!' })).status === 201);

const selfDemote = await call('PATCH', `/users/${admin.user.id}`, { role: 'Viewer' }, admin.accessToken);
check('un Admin ne peut pas se retirer ses propres droits', selfDemote.status === 400, selfDemote.data?.message);
check('un Admin ne peut pas supprimer son propre compte', (await call('DELETE', `/users/${admin.user.id}`, null, admin.accessToken)).status === 400);

const removed = await call('DELETE', `/users/${created.data.id}`, null, admin.accessToken);
check('suppression du compte', removed.status === 200);
check('compte supprimé : connexion refusée', (await call('POST', '/auth/login', { email, password: 'NouveauMdp2026!' })).status === 401);

console.log(`\nBilan : ${results.filter(Boolean).length}/${results.length}`);
process.exitCode = results.every(Boolean) ? 0 : 1;
