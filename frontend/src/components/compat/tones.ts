// Couleurs Vuetify (« error », « teal », « amber »…) ramenées à quatre tons du thème.
export type Tone = 'danger' | 'success' | 'warning' | 'info' | 'neutral';

export function toneOf(color?: string | null): Tone {
  const value = String(color || '').toLowerCase();
  if (!value) return 'neutral';
  if (/error|red|danger|pink/.test(value)) return 'danger';
  if (/warning|amber|orange|yellow/.test(value)) return 'warning';
  if (/info|blue|cyan|indigo|purple|deep/.test(value)) return 'info';
  if (/success|green|teal|primary|secondary|accent/.test(value)) return 'success';
  return 'neutral';
}

/** Classes de texte et de fond teinté pour un ton. */
export const TONE_TEXT: Record<Tone, string> = {
  danger: 'text-destructive',
  success: 'text-primary',
  warning: 'text-amber-600 dark:text-amber-400',
  info: 'text-sky-600 dark:text-sky-400',
  neutral: ''
};

export const TONE_SOFT: Record<Tone, string> = {
  danger: 'bg-destructive/10 text-destructive border-destructive/20',
  success: 'bg-primary/10 text-primary border-primary/20',
  warning: 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300',
  info: 'bg-sky-500/10 text-sky-700 border-sky-500/25 dark:text-sky-300',
  neutral: 'bg-secondary text-secondary-foreground border-transparent'
};
