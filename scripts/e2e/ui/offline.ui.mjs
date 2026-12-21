// Parcours navigateur : l'API n'est pas encore prête à l'ouverture. Tout est simulé, aucune gateway n'est nécessaire.
import { BASE, check, finish, open } from './lib.mjs';

const { browser, page, errors } = await open();
let ready = false;
let meStatus = 200;
let refreshStatus = 502;
await page.route(/\/api\/v1\//, (route) => {
  const url = route.request().url();
  if (!ready) return route.fulfill({ status: 502, body: '' });
  if (url.includes('/auth/me')) return route.fulfill({ status: meStatus, json: { id: 'u', email: 'a@askme.test', fullName: 'A', role: 'Admin' } });
  if (url.includes('/auth/refresh')) return route.fulfill({ status: refreshStatus, json: {} });
  return route.fulfill({ json: [] });
});
const signIn = () => page.evaluate(() => {
  localStorage.setItem('askme_access_token', 'jeton');
  localStorage.setItem('askme_refresh_token', 'relance');
});
const token = () => page.evaluate(() => localStorage.getItem('askme_access_token'));
const shell = page.getByRole('link', { name: 'Espace de travail' });
const seen = (locator) => locator.waitFor({ timeout: 20000 }).then(() => true, () => false);

await signIn();
await page.goto(`${BASE}/dashboards`);
check('API absente : message d’attente', await seen(page.getByText('Le serveur AskMe ne répond pas encore')));
check('API absente : session conservée', (await token()) === 'jeton');
ready = true;
check('API prête : l’application s’ouvre sans reconnexion', (await seen(shell)) && page.url().endsWith('/dashboards'));

ready = true;
meStatus = 401; // jeton expiré, et renouvellement impossible pour une raison technique
await page.goto(`${BASE}/dashboards`);
await seen(page.getByText('Le serveur AskMe ne répond pas encore'));
check('renouvellement en panne : session conservée', (await token()) === 'jeton');

refreshStatus = 401;
check('session refusée par le serveur : retour à la connexion', await page.waitForURL(/\/auth\/login/, { timeout: 20000 }).then(() => true, () => false));
check('session refusée : jeton effacé', (await token()) === null);

await browser.close();
finish(errors);
