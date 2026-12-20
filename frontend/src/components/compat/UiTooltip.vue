<template>
  <TooltipProvider v-if="$slots.activator" :delay-duration="200">
    <Tooltip>
      <TooltipTrigger as-child>
        <slot name="activator" :props="{}" />
      </TooltipTrigger>
      <TooltipContent :side="side">
        <slot>{{ text }}</slot>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
  <span v-else ref="anchor" hidden><slot /></span>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const props = defineProps<{ text?: string; location?: string; activator?: string }>();
const anchor = ref<HTMLElement | null>(null);
const side = computed(() => (['top', 'bottom', 'left', 'right'].includes(props.location || '') ? (props.location as 'top') : 'top'));

// activator="parent" : infobulle native sur l'élément parent (et nom accessible s'il n'en a pas).
onMounted(() => {
  const parent = anchor.value?.parentElement;
  const label = (props.text || anchor.value?.textContent || '').trim();
  if (!parent || !label) return;
  parent.title = label;
  if (!parent.getAttribute('aria-label') && !parent.textContent?.replace(label, '').trim()) parent.setAttribute('aria-label', label);
});
</script>
