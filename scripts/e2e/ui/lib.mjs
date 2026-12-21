// Outils communs des parcours navigateur (Playwright). Voir scripts/e2e/README.md, section « Parcours navigateur ».
import { chromium } from 'playwright';

export const BASE = process.env.UI_URL || 'http://127.0.0.2:5173';
export const ADMIN = { email: 'admin@askme.test', password: 'Password123!' };

let passed = 0;
let failed = 0;
export function check(label, condition, detail = '') {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`${condition ? '✓' : '✗'} ${label}${condition || !detail ? '' : ` — ${detail}`}`);
}

/** Ouvre un navigateur ; `signedIn` dépose le jeton de l'administrateur avant la première page. */
export async function open({ signedIn = false, theme = 'dark', width = 1400 } = {}) {
  // Ascenseurs visibles, comme chez l'utilisateur : masqués, ils cachent les boucles de mise en page.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${BASE}/auth/login`);
  let token = null;
  if (signedIn) {
    const response = await page.request.post(`${BASE}/api/v1/auth/login`, { data: ADMIN });
    token = await response.json();
  }
  await page.evaluate(
    ([session, mode]) => {
      localStorage.setItem('askme_theme', mode);
      if (!session) return;
      localStorage.setItem('askme_access_token', session.accessToken);
      if (session.refreshToken) localStorage.setItem('askme_refresh_token', session.refreshToken);
    },
    [token, theme]
  );
  return { browser, page, errors, token: token?.accessToken };
}

export function finish(errors = []) {
  check('aucune erreur JavaScript dans la page', errors.length === 0, errors.join(' | '));
  console.log(`\n${passed}/${passed + failed} vérifications`);
  if (failed) process.exitCode = 1;
}

/** Crée une source PostgreSQL sur la base de test « connecteurs » (compte lecteur_cx) et renvoie son id. */
export async function createTestSource(page, token, name) {
  const headers = { authorization: `Bearer ${token}` };
  const existing = await (await page.request.get(`${BASE}/api/v1/datasources`, { headers })).json();
  const prefix = name.replace(/\d+$/, ''); // restes du même parcours seulement : les parcours peuvent tourner en parallèle
  for (const item of existing.items || existing) {
    if (item.name.startsWith(prefix)) await page.request.delete(`${BASE}/api/v1/datasources/${item.id}`, { headers });
  }
  const response = await page.request.post(`${BASE}/api/v1/datasources`, {
    headers,
    data: {
      name,
      type: 'postgresql',
      credentials: { username: 'lecteur_cx', password: 'lecteur_cx' },
      connectionConfig: {
        host: process.env.E2E_PG_HOST || '127.0.0.1',
        port: Number(process.env.E2E_PG_PORT || 15432),
        database: 'connecteurs',
        schema: 'public'
      }
    }
  });
  const created = await response.json();
  return {
    id: created.id,
    name,
    remove: () => page.request.delete(`${BASE}/api/v1/datasources/${created.id}`, { headers })
  };
}
