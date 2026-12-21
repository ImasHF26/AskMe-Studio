// Contrôle d'accessibilité : axe-core (WCAG 2 A et AA, contrastes compris) sur chaque écran, thèmes clair et sombre,
// puis clavier (focus visible, Échap). SHOTS=dossier enregistre une capture par écran.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const theme = process.argv[2] === 'light' ? 'light' : 'dark';
const { browser, page, errors, token } = await open({ signedIn: true, theme });
const source = await createTestSource(page, token, `UI a11y ${theme} ${Date.now()}`);
const headers = { authorization: `Bearer ${token}` };
await page.request.post(`${BASE}/api/v1/semantic/${source.id}/generate`, { headers });
const board = await (
  await page.request.post(`${BASE}/api/v1/dashboards`, { headers, data: { name: `Tableau a11y ${theme}`, description: '', datasourceId: source.id } })
).json();
for (const [index, widget] of [
  { title: 'Ventes par canal', type: 'chart', chartType: 'bar', query: 'SELECT canal, SUM(montant) AS total FROM ventes GROUP BY canal' },
  { title: 'Note', type: 'text', chartType: 'table', query: '', config: { text: 'Commentaire de test' } }
].entries()) {
  await page.request.post(`${BASE}/api/v1/dashboards/${board.id}/widgets`, { headers, data: { ...widget, position: { x: index * 6, y: 0, w: 6, h: 4 } } });
}
await page.evaluate((id) => localStorage.setItem('askme_selected_datasource', id), source.id);

const audit = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, '-')}-${theme}.png` });
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] });
    return result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`.slice(0, 220)) }));
  });
  check(`${name} (${theme}) : aucune violation WCAG A/AA`, violations.length === 0, violations.map((v) => `\n   ${v.id} ×${v.nodes.length}\n     ${v.nodes.slice(0, 6).join('\n     ')}`).join(''));
};

const routes = {
  sources: '/datasources',
  'explorateur': `/datasets/${source.id}`,
  'couche sémantique': `/semantic/${source.id}`,
  'espace de travail': '/workspace',
  playground: '/playground',
  'tableaux de bord': '/dashboards',
  builder: `/dashboards/${board.id}/edit`,
  visualisation: `/dashboards/${board.id}/view`,
  supervision: '/monitoring',
  utilisateurs: '/admin/users',
  'modèles IA': '/admin/llm'
};
for (const [name, route] of Object.entries(routes)) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' }).catch(() => undefined);
  await page.waitForTimeout(700); // fin des transitions, sinon axe mesure des contrastes intermédiaires
  await audit(name);
}

await page.goto(`${BASE}/workspace`);
const input = page.getByRole('textbox', { name: 'Posez vos questions à vos données…' });
await input.fill('montant des ventes par canal');
await input.press('Enter');
await page.getByRole('button', { name: 'Afficher les informations de la réponse AskMe' }).last().waitFor({ timeout: 30000 });
await page.waitForTimeout(900);
await audit('réponse du chat');
await page.getByRole('button', { name: 'Afficher les informations de la réponse AskMe' }).last().click();
await page.getByText('Étapes du pipeline').waitFor();
await page.waitForTimeout(400);
await audit('inspecteur de réponse');

await page.goto(`${BASE}/semantic/${source.id}`);
await page.getByRole('switch', { name: 'Enrichissement IA' }).click();
await page.getByRole('button', { name: 'Regénérer' }).first().click();
await page.getByRole('button', { name: 'Sauvegarder', exact: true }).first().waitFor({ timeout: 30000 });
await page.waitForTimeout(500);
await audit('proposition sémantique');
await page.getByRole('tab', { name: /Colonnes/ }).first().click();
await page.waitForTimeout(500);
await audit('colonnes de la proposition');

await page.goto(`${BASE}/admin/users`);
await page.getByRole('button', { name: 'Nouvel utilisateur' }).focus();
await page.keyboard.press('Enter');
await page.getByRole('dialog').waitFor();
await page.waitForTimeout(400);
await audit('dialogue');
check('clavier : le focus entre dans le dialogue', await page.evaluate(() => Boolean(document.activeElement?.closest('[role=dialog]'))));
await page.keyboard.press('Escape');
await page.getByRole('dialog').waitFor({ state: 'hidden' });

await page.goto(`${BASE}/workspace`);
await page.waitForTimeout(800);
let invisible = 0;
for (let i = 0; i < 15; i += 1) {
  await page.keyboard.press('Tab');
  await page.waitForTimeout(170);
  const visible = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return true;
    const s = getComputedStyle(el);
    return s.boxShadow !== 'none' || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0);
  });
  if (!visible) invisible += 1;
}
check('clavier : focus visible sur les 15 premiers arrêts', invisible === 0, `${invisible} sans indicateur`);

await page.setViewportSize({ width: 390, height: 800 });
await page.goto(`${BASE}/workspace`);
const send = page.getByRole('button', { name: 'Envoyer la question' });
await send.waitFor();
const box = await send.boundingBox();
check('mobile (390 px) : bouton d’envoi entièrement visible', box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));

await page.request.delete(`${BASE}/api/v1/dashboards/${board.id}`, { headers });
await source.remove();
await browser.close();
finish(errors);
