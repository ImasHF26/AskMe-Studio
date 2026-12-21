import { ref, watch } from 'vue';

export type ThemeMode = 'dark' | 'light';

const THEME_KEY = 'askme_theme';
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
