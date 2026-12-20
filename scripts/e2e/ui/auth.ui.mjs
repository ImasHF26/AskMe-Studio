// Parcours navigateur : connexion et inscription (écrans shadcn-vue, V3-6).
import { BASE, ADMIN, check, finish, open } from './lib.mjs';

const { browser, page, errors } = await open();
const password = page.getByLabel('Mot de passe', { exact: true });

await page.goto(`${BASE}/auth/login`);
await page.getByLabel('Adresse e-mail').fill(ADMIN.email);
await password.fill('mauvais');
await page.getByRole('button', { name: 'Se connecter' }).click();
await page.getByRole('alert').waitFor({ timeout: 5000 }).catch(() => undefined);
check('mauvais mot de passe : message d’erreur', (await page.getByRole('alert').count()) === 1);

await page.getByRole('button', { name: 'Afficher le mot de passe' }).click();
check('bouton œil : mot de passe affiché', (await password.getAttribute('type')) === 'text');

await password.fill(ADMIN.password);
await page.getByRole('button', { name: 'Se connecter' }).click();
const reached = await page.waitForURL('**/workspace', { timeout: 10000 }).then(() => true, () => false);
check('bon mot de passe : redirection vers /workspace', reached, page.url());
check('barre latérale visible après connexion', await page.getByRole('link', { name: 'Sources de données' }).isVisible());

await page.evaluate(() => localStorage.clear());
await page.goto(`${BASE}/datasources`);
const redirected = await page.waitForURL('**/auth/login**', { timeout: 5000 }).then(() => true, () => false);
check('page protégée sans jeton : renvoi vers la connexion', redirected, page.url());

await page.goto(`${BASE}/auth/register`);
await page.getByRole('heading', { name: 'Créer un compte' }).waitFor();
for (const label of ['Nom complet', 'Adresse e-mail', 'Mot de passe']) {
  check(`inscription : champ « ${label} » étiqueté`, (await page.getByLabel(label, { exact: true }).count()) === 1);
}
await page.getByRole('link', { name: 'Se connecter' }).click();
check('lien inscription → connexion', await page.waitForURL('**/auth/login', { timeout: 5000 }).then(() => true, () => false));

await browser.close();
finish(errors);
