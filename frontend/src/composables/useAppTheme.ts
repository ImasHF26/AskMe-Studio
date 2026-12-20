import { ref, watch } from 'vue';
import { useTheme } from 'vuetify';

export type ThemeMode = 'dark' | 'light';

const THEME_KEY = 'askme_theme';
// Valeurs de la 2.2 (« askmeDark ») encore lues pour ne pas perdre le choix des utilisateurs.
/** Thème courant, partagé (lecture libre dans tous les composants). */
export const themeMode = ref<ThemeMode>(localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark');

function applyDocument(value: ThemeMode) {
  const root = document.documentElement;
  root.classList.toggle('dark', value === 'dark');
  root.dataset.askmeTheme = value;
  root.style.colorScheme = value;
}
applyDocument(themeMode.value);
watch(themeMode, (value) => {
  localStorage.setItem(THEME_KEY, value);
  applyDocument(value);
});

export const toggleTheme = () => (themeMode.value = themeMode.value === 'dark' ? 'light' : 'dark');

/** À appeler une seule fois (App.vue) : garde le thème Vuetify des écrans pas encore migrés aligné. */
export function useVuetifyThemeSync() {
  const vuetify = useTheme();
  const sync = (value: ThemeMode) => (vuetify.global.name.value = value === 'light' ? 'light' : 'askmeDark');
  sync(themeMode.value);
  watch(themeMode, sync);
}
