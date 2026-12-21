// Parcours navigateur : administration — utilisateurs (création, rôle, suppression), modèles IA et supervision.
import { BASE, check, finish, open } from './lib.mjs';

const { browser, page, errors, token } = await open({ signedIn: true });
const headers = { authorization: `Bearer ${token}` };
for (const user of await (await page.request.get(`${BASE}/api/v1/users`, { headers })).json().catch(() => [])) {
  if (user.email?.startsWith('ui-')) await page.request.delete(`${BASE}/api/v1/users/${user.id}`, { headers }); // restes d'un parcours interrompu
}
const email = `ui-${Date.now()}@askme.test`;

await page.goto(`${BASE}/admin/users`);
await page.getByRole('button', { name: 'Nouvel utilisateur' }).click();
const dialog = page.getByRole('dialog');
await dialog.waitFor({ timeout: 5000 });
await dialog.getByLabel('Nom complet').fill('Compte UI');
await dialog.getByLabel('Email').fill(email);
await dialog.getByLabel('Mot de passe initial').fill('Password123!');
await dialog.getByRole('button', { name: 'Créer' }).click();
const row = page.locator('tr', { hasText: email });
check('utilisateur créé et listé', await row.waitFor({ timeout: 10000 }).then(() => true, () => false));

await page.getByRole('combobox', { name: `Rôle de ${email}` }).click();
await page.getByRole('option', { name: 'Viewer' }).click();
await page.waitForTimeout(800);
const users = await (await page.request.get(`${BASE}/api/v1/users`, { headers })).json();
check('rôle modifié côté serveur', users.find((u) => u.email === email)?.role === 'Viewer', users.find((u) => u.email === email)?.role);

await page.getByRole('button', { name: `Supprimer ${email}` }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
check('utilisateur supprimé', await row.waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false));

await page.goto(`${BASE}/admin/llm`);
check('modèles IA : modèles par défaut', await page.getByText('Modèles par défaut').waitFor({ timeout: 10000 }).then(() => true, () => false));
check('modèles IA : sélecteur Text-to-SQL', (await page.getByRole('combobox').count()) >= 4);

await page.goto(`${BASE}/monitoring`);
check('supervision : indicateurs', await page.getByText('Taux de succès').waitFor({ timeout: 10000 }).then(() => true, () => false));
const rate = await page.locator('.kpi-value').nth(1).innerText();
check('supervision : taux de succès ≤ 100 %', Number.parseFloat(rate) <= 100, rate);
await page.getByRole('tab', { name: /Historique des Traces/ }).click();
check('supervision : onglet des traces', await page.getByRole('tab', { name: /Historique des Traces/, selected: true }).waitFor({ timeout: 5000 }).then(() => true, () => false));

await browser.close();
finish(errors);
