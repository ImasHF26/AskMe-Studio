// Parcours navigateur : sources de données (grille des types avec logos, formulaire, test, ajout, suppression).
// Prérequis : base « connecteurs » et compte lecteur_cx sur le PostgreSQL de test (voir connectors.e2e.mjs).
import { BASE, check, finish, open } from './lib.mjs';

const PG = { host: process.env.E2E_PG_HOST || '127.0.0.1', port: process.env.E2E_PG_PORT || '15432' };
const NAME = `UI ${Date.now()}`;
const { browser, page, errors, token } = await open({ signedIn: true });

// Sources « UI … » laissées par un parcours interrompu.
const headers = { authorization: `Bearer ${token}` };
const existing = await (await page.request.get(`${BASE}/api/v1/datasources`, { headers })).json();
for (const item of existing.items || existing) {
  if (/^UI \d+$/.test(item.name)) await page.request.delete(`${BASE}/api/v1/datasources/${item.id}`, { headers });
}

await page.goto(`${BASE}/datasources?step=connect`);
await page.waitForLoadState('networkidle');
const add = page.getByRole('button', { name: 'Ajouter une source' });
if (await add.isVisible()) await add.click();

const picker = page.getByRole('heading', { name: 'Choisir le type de source' });
check('grille des types affichée', await picker.isVisible());
for (const group of ['Bases de données', 'PostgreSQL managé et compatibles', 'Entrepôts et analytique', 'NoSQL', 'Fichiers']) {
  check(`groupe « ${group} »`, await page.getByRole('heading', { name: group, exact: true }).isVisible());
}
const cards = page.locator('button[aria-pressed]');
const cardCount = await cards.count();
check('une carte par moteur du catalogue (19)', cardCount === 19, String(cardCount));
const brandLogos = await page.locator('button[aria-pressed] svg path[fill]').count();
check('logos de marque (simple-icons) sur 12 cartes', brandLogos === 12, String(brandLogos));
check('nom accessible des cartes = nom du produit', (await page.getByRole('button', { name: 'SQL Server', exact: true }).count()) === 1);

await page.getByLabel('Rechercher un type de source').fill('maria');
check('recherche « maria » : une seule carte', (await cards.count()) === 1);
await page.getByLabel('Rechercher un type de source').fill('');

await page.getByRole('button', { name: 'PostgreSQL', exact: true }).click();
check('formulaire PostgreSQL ouvert', await page.getByRole('heading', { name: /Nouvelle source · PostgreSQL/ }).isVisible());
await page.getByLabel('Nom de la connexion').fill(NAME);
await page.getByLabel('Hôte').fill(PG.host);
await page.getByLabel('Port').fill(PG.port);
await page.getByLabel('Base de données').fill('connecteurs');
await page.getByLabel('Utilisateur').fill('lecteur_cx');
await page.getByLabel('Mot de passe').fill('lecteur_cx');
await page.getByRole('button', { name: 'Charger les schémas' }).click();
await page.waitForFunction(() => document.querySelectorAll('#ds-schema-options option').length > 0, null, { timeout: 10000 }).catch(() => undefined);
const schemaValue = await page.getByLabel('Schéma PostgreSQL').inputValue();
check('schémas chargés depuis la base', schemaValue.length > 0, schemaValue);

await page.getByRole('button', { name: 'Tester la connexion' }).click();
const status = page.getByRole('status');
await status.waitFor({ timeout: 15000 }).catch(() => undefined);
check('test de connexion réussi', (await status.getAttribute('class'))?.includes('text-primary') === true, await status.innerText().catch(() => ''));

await page.getByRole('button', { name: 'Ajouter la source' }).click();
// Après l'ajout, le parcours passe à l'étape « Explorer » ; on revient à la liste.
await page.waitForURL(/step=explore/, { timeout: 15000 }).catch(() => undefined);
check('ajout : passage à l’étape Explorer', page.url().includes('step=explore'), page.url());
await page.getByRole('button', { name: /Connexion/ }).click();
const row = page.getByRole('button', { name: `${NAME} PostgreSQL` });
check('nouvelle source dans la liste', await row.isVisible());
check('nouvelle source active', (await row.getAttribute('aria-current')) === 'true');

await page.getByRole('button', { name: `Supprimer ${NAME}` }).click();
await page.getByRole('dialog').waitFor();
check('dialogue de suppression', await page.getByRole('dialog').getByText(NAME).isVisible());
await page.getByRole('button', { name: 'Supprimer définitivement' }).click();
await page.getByRole('dialog').waitFor({ state: 'hidden' });
await page.waitForTimeout(500);
check('source supprimée', (await row.count()) === 0);

await browser.close();
finish(errors);
