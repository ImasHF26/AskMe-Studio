// Parcours navigateur : tableaux de bord — création, ouverture du builder et de l'éditeur de widget, suppression.
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const source = await createTestSource(page, token, `UI dashboards ${Date.now()}`);
const name = `Tableau UI ${Date.now()}`;
const headers = { authorization: `Bearer ${token}` };
await page.request.post(`${BASE}/api/v1/semantic/${source.id}/generate`, { headers });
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

// Widgets de hauteurs différentes : un graphique au repos ne doit pas se redessiner (boucle ascenseur ↔ largeur).
const dashboardId = new URL(page.url()).pathname.split('/')[2];
const regions = ['Casablanca-Settat', 'Rabat-Salé-Kénitra', 'Tanger-Tétouan-Al Hoceïma', 'National', 'Fès-Meknès', 'Marrakech-Safi'];
const samples = [
  { chartType: 'bar', h: 5, columns: ['region', 'total'], rows: regions.map((region, i) => ({ region, total: 60 - 7 * i })) },
  { chartType: 'line', h: 8, columns: ['mois', 'total'], rows: [1, 2, 3].map((i) => ({ mois: `202${i + 2}-01-01`, total: 1000 * i })) },
  { chartType: 'pie', h: 6, columns: ['region', 'total'], rows: regions.slice(0, 4).map((region, i) => ({ region, total: 10 + i })) },
  { chartType: 'bar', h: 7, columns: ['annee', 'total'], rows: [2023, 2024, 2025].map((annee, i) => ({ annee, total: 5000 + i })) }
];
for (const [i, { h, chartType, columns, rows }] of samples.entries()) {
  await page.request.post(`${BASE}/api/v1/dashboards/${dashboardId}/widgets`, {
    headers,
    data: { title: `Test ${i}`, type: 'chart', chartType, position: { x: (i % 2) * 6, y: i < 2 ? 0 : 8, w: 6, h }, query: '', config: { datasourceId: source.id, columns, rows } }
  });
}
await page.request.post(`${BASE}/api/v1/dashboards/${dashboardId}/widgets`, {
  headers,
  data: { title: 'KPI', type: 'kpi', chartType: 'table', position: { x: 0, y: 16, w: 3, h: 4 }, query: '', config: { datasourceId: source.id, columns: ['total'], rows: [{ total: 60 }], value: 60, executionMs: 7970, caption: '7970 ms' } }
});
for (const [width, height] of [[1400, 860], [1845, 867], [1100, 700]]) {
  await page.setViewportSize({ width, height });
  await page.reload();
  await page.locator('.apexcharts-svg').nth(samples.length - 1).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const redraws = await page.evaluate(async () => {
    let count = 0;
    const spy = new MutationObserver((list) => (count += list.filter((m) => [...m.addedNodes].some((n) => n.classList?.contains('apexcharts-canvas'))).length));
    document.querySelectorAll('.apex-chart').forEach((element) => spy.observe(element, { childList: true, subtree: true }));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return count;
  });
  check(`graphiques immobiles au repos (${width}×${height})`, redraws === 0, `${redraws} redessins en 2,5 s`);
}
await page.setViewportSize({ width: 1400, height: 860 });
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dash-widgets.png` });

const kpi = page.locator('.studio-widget', { has: page.locator('.kpi-widget') });
await kpi.scrollIntoViewIfNeeded();
const kpiText = await kpi.locator('.kpi-widget').innerText();
check("KPI : valeur sans temps d'exécution", kpiText.includes('60') && !/\d+ ms/.test(kpiText), kpiText);
if (process.env.SHOTS) await page.locator('.vue-grid-item', { has: kpi }).screenshot({ path: `${process.env.SHOTS}/dash-kpi.png` });

// Couleurs : choisies dans l'inspecteur, gardées après rechargement ; une couleur par part pour un anneau.
const barWidget = page.locator('.studio-widget', { has: page.getByText('Test 0', { exact: true }) });
await barWidget.locator('.widget-head').click();
const swatches = page.locator('.right-sidebar .color-picker input');
await swatches.first().waitFor({ timeout: 5000 });
check('couleurs : une seule pour des barres simples', (await swatches.count()) === 1, `${await swatches.count()}`);
await swatches.first().fill('#ff0000');
await page.waitForTimeout(800);
await page.reload();
await barWidget.locator('.apexcharts-bar-area').first().waitFor({ timeout: 15000 });
const fill = await barWidget.locator('.apexcharts-bar-area').first().getAttribute('fill');
check('couleurs : couleur choisie gardée après rechargement', /255,\s*0,\s*0|#ff0000/i.test(fill), fill);
await page.locator('.studio-widget', { has: page.getByText('Test 2', { exact: true }) }).locator('.widget-head').click();
await page.waitForTimeout(400);
check('couleurs : une par part pour un anneau', (await swatches.count()) === 4, `${await swatches.count()}`);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dash-colors.png` });

// Fenêtre « Modifier » plus haute que l'écran : elle défile jusqu'à ses boutons, et le JSON a sa propre barre.
await page.setViewportSize({ width: 1400, height: 700 });
await barWidget.getByTitle('Modifier').click();
await editor.waitFor({ timeout: 5000 });
await editor.locator('summary', { hasText: 'Configuration avancée JSON' }).click();
const json = editor.getByLabel('Widget config');
await json.waitFor({ timeout: 5000 });
const saveButton = editor.getByRole('button', { name: 'Save', exact: true });
await editor.hover();
await page.mouse.wheel(0, 3000);
await page.waitForTimeout(400);
const [saveBox, editorBox] = [await saveButton.boundingBox(), await editor.boundingBox()];
check("éditeur : défile jusqu'aux boutons", saveBox.y + saveBox.height <= editorBox.y + editorBox.height + 1, `${Math.round(saveBox.y + saveBox.height)} / ${Math.round(editorBox.y + editorBox.height)} px`);
check('éditeur : le JSON défile', await json.evaluate((node) => node.scrollHeight > node.clientHeight + 20 && getComputedStyle(node).overflowY !== 'hidden'));
check('éditeur : la couleur choisie est dans le JSON', (await json.inputValue()).includes('#ff0000'));
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dash-editor.png` });
await editor.locator('.color-picker').getByRole('button').click();
check("éditeur : retour aux couleurs d'origine", !(await json.inputValue()).includes('#ff0000'));
await page.keyboard.press('Escape');
await editor.waitFor({ state: 'hidden', timeout: 5000 });
await page.setViewportSize({ width: 1400, height: 860 });

// Hiérarchie année → trimestre → mois : un clic dans la courbe, ou sur le nom de la période, détaille.
const months = [2023, 2024].flatMap((annee) => Array.from({ length: 12 }, (_, i) => ({ annee, trimestre: Math.floor(i / 3) + 1, mois: i + 1, ventes: 10 + i })));
const drillId = (await (await page.request.post(`${BASE}/api/v1/dashboards/${dashboardId}/widgets`, {
  headers,
  data: { title: 'Hiérarchie', type: 'chart', chartType: 'line', position: { x: 0, y: 20, w: 12, h: 6 }, query: '', config: { datasourceId: source.id, columns: ['annee', 'trimestre', 'mois', 'ventes'], rows: months } }
})).json()).id;
await page.reload();
const drill = page.locator('.studio-widget', { hasText: 'Hiérarchie temporelle' });
await drill.locator('.apexcharts-svg').waitFor({ timeout: 15000 });
await drill.scrollIntoViewIfNeeded();
await page.waitForTimeout(800);
const labels = () => drill.locator('.apexcharts-xaxis-label title').allTextContents();
const plot = await drill.locator('.apexcharts-grid').boundingBox();
await page.mouse.move(plot.x + plot.width * 0.9, plot.y + plot.height / 2);
await page.mouse.move(plot.x + plot.width * 0.95, plot.y + plot.height / 2);
await page.mouse.click(plot.x + plot.width * 0.95, plot.y + plot.height / 2);
await page.waitForTimeout(800);
check('hiérarchie : un clic sur une année de la courbe montre ses trimestres', (await labels()).join() === 'T1,T2,T3,T4' && (await drill.locator('.time-drill-controls').innerText()).includes('2024'), (await labels()).join());
await drill.locator('.apexcharts-xaxis-label').nth(1).click();
await page.waitForTimeout(800);
check('hiérarchie : un clic sur le nom du trimestre montre ses mois', (await labels()).join() === 'Avr,Mai,Juin', (await labels()).join());
await drill.getByRole('button', { name: 'Année', exact: true }).click();
await page.waitForTimeout(800);
check('hiérarchie : retour aux années', (await labels()).join() === '2023,2024', (await labels()).join());
if (process.env.SHOTS) await drill.screenshot({ path: `${process.env.SHOTS}/dash-drill.png` });
await page.request.delete(`${BASE}/api/v1/dashboards/${dashboardId}/widgets/${drillId}`, { headers });
await page.reload();
await page.locator('.apexcharts-svg').nth(samples.length - 1).waitFor({ timeout: 15000 });

await page.getByTitle('Alimenter avec AskMe').first().click();
const need = page.getByLabel('Besoin métier');
await need.waitFor({ timeout: 5000 });
await page.waitForTimeout(400);
const composer = await page.locator('.dialog-body').boundingBox();
check('copilot de widget : contenu visible', composer.height > 200, `${Math.round(composer.height)} px`);
const closeBox = await page.locator('.dialog-head button').boundingBox();
check('copilot de widget : fermeture à droite', closeBox.x + closeBox.width > composer.x + composer.width - 60, `x = ${Math.round(closeBox.x)}`);
await need.fill('montant des ventes par canal');
await page.getByRole('button', { name: 'Générer l’aperçu' }).click();
const confirm = page.getByRole('button', { name: 'Valider et ajouter au dashboard' });
check('copilot de widget : aperçu généré', await confirm.waitFor({ timeout: 30000 }).then(() => true, () => false));
await page.waitForTimeout(800);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dash-copilot.png` });
await confirm.click();
check('copilot de widget : widget alimenté', await page.locator('.studio-widget').getByText('montant des ventes par canal').first().waitFor({ timeout: 10000 }).then(() => true, () => false));
check('copilot de widget : fenêtre refermée', await need.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false));

// Palette : le type choisi survit à l'alimentation, sauf si les données ne s'y prêtent pas.
const palette = page.locator('.palette-item');
check('palette : seize éléments', (await palette.count()) === 16, `${await palette.count()}`);
for (const [asset, question, expected] of [
  ['Carte de chaleur', 'montant des ventes par canal et par région', 'Carte de chaleur'],
  ['Anneau', 'montant des ventes par canal', 'Anneau'],
  ['Nuage de points', 'montant des ventes par canal', null],
  ['Treemap', 'montant des ventes par canal', 'Treemap'],
  ['Entonnoir', 'montant des ventes par canal', 'Entonnoir'],
  ['Radar', 'montant des ventes par région', 'Radar'],
  ['Jauge', 'montant des ventes par canal', null]
]) {
  await palette.filter({ hasText: asset }).click();
  const empty = page.locator('.studio-widget', { hasText: `${asset} vide` });
  await empty.getByRole('button', { name: 'Alimenter avec AskMe' }).last().click();
  await need.fill(question);
  await page.getByRole('button', { name: 'Générer l’aperçu' }).click();
  await confirm.waitFor({ timeout: 30000 });
  const notice = await page.getByText('Ces données ne se prêtent pas').count();
  const title = await page.locator('.studio-composer .chart-header strong').first().innerText();
  check(`palette : ${asset} ${expected ? 'gardé' : 'remplacé, avec explication'}`, expected ? title === expected && !notice : title !== asset && notice === 1, `${title}, avis ${notice}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/palette-${asset.split(' ')[0]}.png` });
  await confirm.click();
  await need.waitFor({ state: 'hidden', timeout: 5000 });
}
await page.waitForTimeout(800);
const cell = await page.locator('.studio-widget .apexcharts-heatmap-rect').first().boundingBox();
check('carte de chaleur lisible dans un petit widget', cell.height > 12, `${Math.round(cell.height)} px par ligne`);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/palette.png` });

await page.goto(`${BASE}/dashboards`);
await row.waitFor({ timeout: 10000 });
await row.click();
await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
check('tableau supprimé', await row.waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false));

await source.remove();
await browser.close();
finish(errors);
