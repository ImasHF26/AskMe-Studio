// Parcours navigateur : tableaux de bord — création, ouverture du builder et de l'éditeur de widget, suppression.
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const source = await createTestSource(page, token, `UI dashboards ${Date.now()}`);
const name = `Tableau UI ${Date.now()}`;
const headers = { authorization: `Bearer ${token}` };
for (const item of await (await page.request.get(`${BASE}/api/v1/dashboards`, { headers })).json()) {
  if (item.name?.startsWith('Tableau UI ')) await page.request.delete(`${BASE}/api/v1/dashboards/${item.id}`, { headers }); // restes d'un parcours interrompu
}

await page.goto(`${BASE}/dashboards`);
await page.getByRole('button', { name: 'Nouveau dashboard' }).click();
const dialog = page.getByRole('dialog');
check('dialogue de création ouvert', await dialog.waitFor({ timeout: 5000 }).then(() => true, () => false));
await dialog.getByLabel('Nom du tableau de bord').fill(name);
await dialog.getByRole('combobox', { name: 'Datasource' }).click();
await page.getByRole('option', { name: source.name ?? /UI dashboards/ }).click();
await dialog.getByRole('button', { name: 'Créer' }).click();
check('dialogue fermé après création', await dialog.waitFor({ state: 'hidden', timeout: 15000 }).then(() => true, () => false));

const row = page.locator('.ag-row', { hasText: name });
check('ligne du tableau dans la grille', await row.waitFor({ timeout: 10000 }).then(() => true, () => false));
await row.click();
await page.getByRole('button', { name: 'Ouvrir Builder', exact: true }).click();
check('builder ouvert', await page.waitForURL(/\/dashboards\/[^/]+\/edit$/, { timeout: 10000 }).then(() => true, () => false));
check('builder : nom du tableau', await page.getByText(name).first().waitFor({ timeout: 10000 }).then(() => true, () => false));

const addWidget = page.getByRole('button', { name: 'Ajouter un widget' });
await addWidget.waitFor({ timeout: 10000 });
await addWidget.click();
const editor = page.getByRole('dialog');
check("éditeur de widget ouvert", await editor.waitFor({ timeout: 5000 }).then(() => true, () => false));
await page.keyboard.press('Escape');
check("éditeur fermé par Échap", await editor.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false));

await page.goto(`${BASE}/dashboards`);
await row.waitFor({ timeout: 10000 });
await row.click();
await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
check('tableau supprimé', await row.waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false));

await source.remove();
await browser.close();
finish(errors);
