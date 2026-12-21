// Parcours navigateur : couche sémantique — génération d'une proposition, sauvegarde, puis suppression.
import { BASE, check, createTestSource, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const source = await createTestSource(page, token, `UI semantic ${Date.now()}`);
check('source de test créée', Boolean(source.id));

await page.goto(`${BASE}/semantic/${source.id}`);
const generate = page.getByRole('button', { name: 'Générer la couche sémantique' });
check('état vide : bouton de génération', await generate.waitFor({ timeout: 15000 }).then(() => true, () => false));
const aiSwitch = page.getByRole('switch', { name: 'Enrichissement IA' });
if (await aiSwitch.isChecked().catch(() => false)) await aiSwitch.click(); // pas de LLM dans l'environnement de test
await generate.click();

const save = page.getByRole('button', { name: 'Sauvegarder', exact: true }).first();
check('proposition générée', await save.waitFor({ timeout: 60000 }).then(() => true, () => false));
check('proposition valide (sauvegarde possible)', await save.isEnabled());
await save.click();
const dialog = page.getByRole('dialog');
await dialog.waitFor({ timeout: 5000 });
check('confirmation : nombre de tables', /\d+ tables/.test(await dialog.innerText()));
await dialog.getByRole('button', { name: 'Sauvegarder' }).click();

const active = page.getByRole('heading', { name: 'Couche sémantique active' });
check('couche sauvegardée', await active.waitFor({ timeout: 30000 }).then(() => true, () => false));
const counts = await page.locator('.saved-counts').innerText().catch(() => '');
check('compteurs : tables et colonnes', /[1-9]\d* tables/.test(counts) && /[1-9]\d* colonnes/.test(counts), counts.replace(/\s+/g, ' '));

await page.getByRole('button', { name: 'Supprimer' }).first().click();
await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
check('couche supprimée : retour à l’état vide', await generate.waitFor({ timeout: 15000 }).then(() => true, () => false));

await source.remove();
await browser.close();
finish(errors);
