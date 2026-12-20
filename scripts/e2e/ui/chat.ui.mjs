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

await source.remove();
await browser.close();
finish(errors);
