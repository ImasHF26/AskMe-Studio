import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from 'vue';
import { createPinia, defineStore, setActivePinia } from 'pinia';
import { resetUserStores, trackUserStores } from '../src/stores/reset.ts';

test('à la déconnexion, les données du compte précédent sont vidées ; la session reste gérée par auth', () => {
  const pinia = createPinia();
  pinia.use(trackUserStores);
  createApp({}).use(pinia); // les plugins Pinia ne s'appliquent qu'une fois installée dans une app
  setActivePinia(pinia);

  const useSources = defineStore('datasource', { state: () => ({ datasources: [] as string[] }) });
  const useSemantic = defineStore('semantic', { state: () => ({ layer: null as null | { tables: string[] } }) });
  const useAuth = defineStore('auth', { state: () => ({ accessToken: '' }) });

  useSources().datasources.push('Test EDA — fichier brut (Moussa)');
  useSemantic().layer = { tables: ['fichier_brut'] };
  useAuth().accessToken = 'jeton-en-cours';

  resetUserStores();

  assert.deepEqual(useSources().datasources, []);
  assert.equal(useSemantic().layer, null);
  assert.equal(useAuth().accessToken, 'jeton-en-cours');
});
