import type { PiniaPlugin, Store } from 'pinia';

// Tous les stores sauf la session (« auth ») contiennent des données du compte connecté : sources, couches, tableaux de bord…
const userStores = new Set<Store>();

/** Plugin Pinia : recense chaque store de données à sa création. */
export const trackUserStores: PiniaPlugin = ({ store }) => {
  if (store.$id !== 'auth') userStores.add(store);
};

/** Vide les données du compte précédent : sans cela, elles restent affichées au compte suivant jusqu'au rechargement de la page. */
export function resetUserStores(): void {
  for (const store of userStores) store.$reset();
}
