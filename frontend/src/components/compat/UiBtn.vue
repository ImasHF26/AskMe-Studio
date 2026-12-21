<template>
  <!-- La clé force un remontage si `to` arrive après coup : reka-ui ne lit `as-child` qu’au montage. -->
  <Button
    :key="to ? 'link' : 'button'"
    :variant="shadcnVariant"
    :size="shadcnSize"
    :disabled="disabled || loading"
    :as-child="Boolean(to)"
    :type="to ? undefined : type || 'button'"
    :class="[block && 'w-full', toneText, toggle && isActive && 'bg-accent text-accent-foreground dark:border-primary dark:bg-accent']"
    :aria-label="ariaLabel"
    :aria-pressed="toggle ? isActive : undefined"
    :title="title"
    @click="onClick"
  >
    <RouterLink v-if="to" :to="to"><BtnContent /></RouterLink>
    <BtnContent v-else />
  </Button>
</template>

<script setup lang="ts">
import { computed, h, inject, useAttrs, useSlots } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { Loader2 } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import UiIcon from './UiIcon.vue';
import { BTN_TOGGLE, type BtnToggleContext } from './keys';
import { TONE_TEXT, toneOf } from './tones';

defineOptions({ inheritAttrs: true });
const props = defineProps<{
  variant?: string;
  size?: string;
  color?: string;
  icon?: string | boolean;
  prependIcon?: string;
  appendIcon?: string;
  loading?: boolean;
  disabled?: boolean;
  block?: boolean;
  to?: RouteLocationRaw;
  title?: string;
  value?: unknown;
  type?: 'button' | 'submit' | 'reset';
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const slots = useSlots();
const attrs = useAttrs();
const toggle = inject<BtnToggleContext | null>(BTN_TOGGLE, null);

const tone = computed(() => toneOf(props.color));
const iconOnly = computed(() => Boolean(props.icon) && !slots.default);
const isActive = computed(() => Boolean(toggle) && toggle!.isActive(props.value));

const shadcnVariant = computed(() => {
  const variant = props.variant || 'elevated';
  if (variant === 'text' || variant === 'plain') return 'ghost';
  if (variant === 'outlined') return 'outline';
  if (variant === 'tonal') return 'secondary';
  // flat / elevated : bouton plein seulement s'il a une couleur.
  if (tone.value === 'danger') return 'destructive';
  return props.color ? 'default' : 'outline';
});
const toneText = computed(() =>
  ['ghost', 'outline', 'secondary'].includes(shadcnVariant.value) && tone.value !== 'neutral' ? TONE_TEXT[tone.value] : ''
);
const shadcnSize = computed(() => {
  const small = props.size === 'x-small' || props.size === 'small';
  if (iconOnly.value) return props.size === 'x-small' ? 'icon-xs' : small ? 'icon-sm' : props.size === 'large' ? 'icon-lg' : 'icon';
  if (props.size === 'x-small') return 'xs';
  if (props.size === 'small') return 'sm';
  if (props.size === 'large' || props.size === 'x-large') return 'lg';
  return 'default';
});
// Bouton icône seule : à défaut d'aria-label ou de titre, l'icône courante donne le nom accessible.
const ICON_NAMES: Record<string, string> = {
  'mdi-close': 'Fermer',
  'mdi-refresh': 'Actualiser',
  'mdi-arrow-left': 'Retour',
  'mdi-delete-outline': 'Supprimer',
  'mdi-trash-can-outline': 'Supprimer',
  'mdi-delete': 'Supprimer',
  'mdi-pencil-outline': 'Modifier',
  'mdi-pencil': 'Modifier',
  'mdi-content-duplicate': 'Dupliquer'
};
const ariaLabel = computed(
  () => (attrs['aria-label'] as string | undefined) || (iconOnly.value ? props.title || ICON_NAMES[String(props.icon)] : undefined)
);

const onClick = (event: MouseEvent) => {
  if (toggle) toggle.select(props.value);
  emit('click', event);
};

const BtnContent = () => [
  props.loading ? h(Loader2, { class: 'animate-spin' }) : props.prependIcon ? h(UiIcon, { icon: props.prependIcon, size: 16 }) : null,
  typeof props.icon === 'string' && !props.loading ? h(UiIcon, { icon: props.icon, size: 16 }) : null,
  slots.default?.(),
  props.appendIcon ? h(UiIcon, { icon: props.appendIcon, size: 16 }) : null
];
</script>
