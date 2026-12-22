// Parcours navigateur : question dans l'espace de travail, étapes du pipeline reçues en flux (SSE) et inspecteur de réponse.
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const source = await createTestSource(page, token, `UI chat ${Date.now()}`);
check('source de test créée', Boolean(source.id));
await page.request.post(`${BASE}/api/v1/semantic/${source.id}/generate`, { headers: { authorization: `Bearer ${token}` } });
await page.evaluate((id) => localStorage.setItem('askme_selected_datasource', id), source.id);

await page.goto(`${BASE}/workspace`);
const input = page.getByRole('textbox', { name: 'Posez vos questions à vos données…' });
await input.waitFor({ timeout: 15000 });
await input.fill('montant des ventes par canal');

const isStream = (path) => (response) => response.url().endsWith(path) && response.request().method() === 'POST';
const generated = page.waitForResponse(isStream('/copilot/query/generate/stream'), { timeout: 30000 });
const executed = page.waitForResponse(isStream('/copilot/query/execute/stream'), { timeout: 30000 });
await input.press('Enter');

const gen = await generated.catch(() => null);
check('génération en flux (text/event-stream)', Boolean(gen?.headers()['content-type']?.includes('text/event-stream')));
const exe = await executed.catch(() => null);
check('exécution en flux (text/event-stream)', Boolean(exe?.headers()['content-type']?.includes('text/event-stream')));

const infoButton = page.getByRole('button', { name: 'Afficher les informations de la réponse AskMe' }).last();
check('réponse affichée', await infoButton.waitFor({ timeout: 30000 }).then(() => true, () => false));
check("indicateur d'attente retiré", (await page.locator('.thinking-row').count()) === 0);

await infoButton.click();
const stepsTitle = page.getByText('Étapes du pipeline');
check('inspecteur : section des étapes', await stepsTitle.waitFor({ timeout: 5000 }).then(() => true, () => false));
const labels = await page.locator('.answer-info-card ol li').allInnerTexts();
check('inspecteur : recherche sémantique listée', labels.some((l) => l.includes('Recherche dans la couche sémantique')), labels.join(' / '));
check('inspecteur : exécution listée', labels.some((l) => l.includes('Exécution sur la source')), labels.join(' / '));
check('inspecteur : une durée par étape', labels.length > 0 && labels.every((l) => /\d+ ms/.test(l)));

check('inspecteur : étapes groupées, sans doublon apparent', (await page.locator('.answer-info-card ol').count()) === 2);
const shot = async (name) => process.env.SHOTS && (await page.waitForTimeout(400), page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
await shot('inspecteur');
const scroll = await page.locator('.answer-info-body').evaluate((el) => {
  el.scrollTop = el.scrollHeight;
  const last = el.lastElementChild.getBoundingClientRect();
  return { bottom: last.bottom, limit: el.closest('[role=dialog]').getBoundingClientRect().bottom, scrolls: el.scrollHeight > el.clientHeight };
});
check('inspecteur : la dernière section est atteignable', scroll.bottom <= scroll.limit + 1, JSON.stringify(scroll));
await shot('inspecteur-bas');
await page.keyboard.press('Escape');

// Agrandissement : la fenêtre sort de la bulle et le tracé occupe la place disponible.
await page.getByRole('button', { name: 'Agrandir' }).last().click();
const big = page.getByRole('dialog', { name: 'Graphique agrandi' });
await big.locator('svg.apexcharts-svg').waitFor({ timeout: 5000 });
await page.waitForTimeout(700);
const boxes = await big.evaluate((el) => {
  const rect = (node) => { const { x, y, width, height } = node.getBoundingClientRect(); return { x, y, width, height }; };
  return { dialog: rect(el), plot: rect(el.querySelector('svg.apexcharts-svg')) };
});
check('graphique agrandi : fenêtre presque plein écran', boxes.dialog.width > 1200 && boxes.dialog.height > 700, JSON.stringify(boxes));
check('graphique agrandi : tracé à la taille de la fenêtre', boxes.plot.width > 1150 && boxes.plot.height > 520, JSON.stringify(boxes));
await shot('agrandi');
await page.setViewportSize({ width: 1000, height: 700 });
await page.waitForTimeout(900);
const fitted = await big.evaluate((el) => el.querySelector('svg.apexcharts-svg').getBoundingClientRect().right <= el.getBoundingClientRect().right);
check('graphique agrandi : suit la taille de la fenêtre', fitted);
await page.setViewportSize({ width: 1400, height: 860 });
await page.keyboard.press('Escape');
check('graphique agrandi : fermé par Échap', await big.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false));

// Épingler, retrouver l'état après rechargement, ajouter à un nouveau tableau, désépingler.
const headers = { authorization: `Bearer ${token}` };
const boards = async () => (await (await page.request.get(`${BASE}/api/v1/dashboards`, { headers })).json()).filter((b) => b.datasourceId === source.id);
await page.getByRole('button', { name: 'Épingler ce graphique', exact: true }).last().click();
const unpin = page.getByRole('button', { name: 'Désépingler ce graphique' }).last();
check('graphique épinglé', await unpin.waitFor({ timeout: 10000 }).then(() => true, () => false));
let [pinned] = await boards();
check('tableau « Graphiques épinglés » créé avec le graphique', pinned?.name === 'Graphiques épinglés' && pinned.widgets.length === 1 && pinned.widgets[0].config.rows.length > 0);
await page.reload();
check('épinglage conservé après rechargement', await unpin.waitFor({ timeout: 15000 }).then(() => true, () => false));

const addTo = page.getByRole('button', { name: 'Ajouter à un tableau de bord' }).last();
await addTo.click();
await shot('menu');
await page.getByRole('menuitem', { name: 'Nouveau tableau de bord…' }).click();
await page.getByLabel('Nom du tableau de bord').fill('Tableau du chat');
await page.getByRole('button', { name: 'Créer et ajouter' }).click();
await page.getByText('Ajouté à « Tableau du chat »').waitFor({ timeout: 10000 });
const board = (await boards()).find((b) => b.name === 'Tableau du chat');
check('graphique ajouté au nouveau tableau', board?.widgets.length === 1);
await addTo.click();
check('déjà ajouté : proposition désactivée', (await page.getByRole('menuitem', { name: 'Tableau du chat' }).getAttribute('aria-disabled')) === 'true');
await page.getByRole('menuitem', { name: /Voir les graphiques épinglés/ }).click();
check('ouverture du tableau épinglé', await page.waitForURL(new RegExp(`/dashboards/${pinned.id}/view$`), { timeout: 10000 }).then(() => true, () => false));
const widget = page.locator('.studio-widget');
await widget.locator('svg.apexcharts-svg').waitFor({ timeout: 15000 });
await page.waitForTimeout(700);
const inside = await widget.evaluate((el) => {
  const body = el.querySelector('.chart-body').getBoundingClientRect();
  const plot = el.querySelector('svg.apexcharts-svg').getBoundingClientRect();
  return { ok: plot.height <= body.height + 1 && plot.width <= body.width + 1, plot: plot.height, body: body.height };
});
check('widget : le graphique tient dans son cadre', inside.ok, JSON.stringify(inside));
await shot('tableau');

await page.goto(`${BASE}/workspace`);
await unpin.waitFor({ timeout: 15000 });
await unpin.click();
await page.getByRole('button', { name: 'Épingler ce graphique', exact: true }).last().waitFor({ timeout: 10000 });
[pinned] = (await boards()).filter((b) => b.config.pinned);
check('graphique désépinglé', pinned.widgets.length === 0);

// La prévision garde le format des périodes : elle vient après l'historique, pas en tête de l'axe.
await page.goto(`${BASE}/workspace`);
await input.waitFor({ timeout: 15000 });
await input.fill('évolution du montant des ventes par mois et prévision');
await input.press('Enter');
await page.getByText('Historique et prévision distingués par la couleur.').last().waitFor({ timeout: 30000 });
const axis = await page.locator('.apexcharts-xaxis-texts-g').last().locator('title').allTextContents();
check('prévision : dernière période de l’axe', axis.length > 2 && axis.at(-1) > axis.at(-2) && !/pr[ée]vision/i.test(axis.join(' ')), axis.slice(-3).join(' | '));

for (const item of await boards()) await page.request.delete(`${BASE}/api/v1/dashboards/${item.id}`, { headers });
await source.remove();
await browser.close();
finish(errors);
