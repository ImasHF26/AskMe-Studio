import { ref, watch } from 'vue';
import { useTheme } from 'vuetify';

export type ThemeMode = 'dark' | 'light';

const THEME_KEY = 'askme_theme';
// Valeurs de la 2.2 (« askmeDark ») encore lues pour ne pas perdre le choix des utilisateurs.
const saved = localStorage.getItem(THEME_KEY);
const mode = ref<ThemeMode>(saved === 'light' ? 'light' : 'dark');

function applyDocument(value: ThemeMode) {
  const root = document.documentElement;
  root.classList.toggle('dark', value === 'dark');
  root.dataset.askmeTheme = value;
  root.style.colorScheme = value;
}
applyDocument(mode.value);

/** Thème clair/sombre partagé : classe `dark` (Tailwind) + thème Vuetify des écrans pas encore migrés. */
export function useAppTheme() {
  const vuetify = useTheme();
  const syncVuetify = (value: ThemeMode) => {
    vuetify.global.name.value = value === 'light' ? 'light' : 'askmeDark';
  };
  syncVuetify(mode.value);
  watch(mode, (value) => {
    localStorage.setItem(THEME_KEY, value);
    applyDocument(value);
    syncVuetify(value);
  });
  return {
    mode,
    toggle: () => (mode.value = mode.value === 'dark' ? 'light' : 'dark')
  };
}
