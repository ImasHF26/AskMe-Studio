import { computed } from 'vue';

/** Message de la première règle Vuetify en échec (`rules: Array<(v) => true | string>`). */
export function useRules(value: () => unknown, // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rules: () => Array<(v: any) => boolean | string> | undefined) {
  return computed(() => {
    for (const rule of rules() || []) {
      const result = rule(value());
      if (result !== true) return typeof result === 'string' ? result : 'Valeur invalide';
    }
    return '';
  });
}

let counter = 0;
export const fieldId = (prefix: string) => `${prefix}-${++counter}`;
