// Parcours navigateur : explorateur de jeux de données (liste des tables, graphe Vue Flow, recherche, aperçu ag-Grid).
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const source = await createTestSource(page, token, `UI datasets ${Date.now()}`);
check('source de test créée', Boolean(source.id));

await page.goto(`${BASE}/datasets/${source.id}`);
const list = page.locator('.schema-table');
await list.first().waitFor({ timeout: 20000 }).catch(() => undefined);
const tableCount = await list.count();
check('tables listées', tableCount > 0, String(tableCount));
const nodeCount = await page.locator('.vue-flow__node').count();
check('un nœud de graphe par table', nodeCount === tableCount, `${nodeCount} nœuds / ${tableCount} tables`);
check('relations détectées (clés étrangères)', (await page.locator('.vue-flow__edge').count()) > 0);

const firstName = (await list.first().locator('strong').innerText()).trim();
await page.getByLabel('Rechercher des tables ou des colonnes').fill(firstName);
await page.waitForTimeout(300);
check('recherche : liste filtrée', (await list.count()) < tableCount || tableCount === 1, String(await list.count()));
await page.getByLabel('Rechercher des tables ou des colonnes').fill('');

await page.locator('.vue-flow__node').first().click({ button: 'right' });
const showData = page.getByRole('button', { name: 'Afficher les données' });
check('clic droit sur un nœud : menu contextuel', await showData.waitFor({ timeout: 5000 }).then(() => true, () => false));
await showData.click();
const preview = page.getByRole('region', { name: 'Table data popup' });
const opened = await preview.waitFor({ timeout: 10000 }).then(() => true, () => false);
check('aperçu ouvert', opened);
if (opened) {
  await page.locator('.ag-row').first().waitFor({ timeout: 15000 }).catch(() => undefined);
  check('aperçu : lignes de données (ag-Grid)', (await page.locator('.ag-row').count()) > 0);
  await page.getByRole('button', { name: "Fermer l'aperçu" }).click();
  check('aperçu fermé', !(await preview.isVisible()));
}

await page.getByRole('button', { name: 'Afficher en plein écran' }).click();
check('plein écran', await page.getByRole('button', { name: 'Quitter le plein écran' }).waitFor({ timeout: 5000 }).then(() => true, () => false));

await source.remove();
await browser.close();
finish(errors);
