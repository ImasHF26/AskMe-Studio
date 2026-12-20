<template>
  <span
    :class="cn('inline-flex shrink-0 items-center justify-center rounded-lg border bg-background', sizes[size])"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  >
    <svg v-if="brand" viewBox="0 0 24 24" class="size-[60%]" aria-hidden="true">
      <path :d="brand.path" :fill="fill" />
    </svg>
    <component :is="fallbackIcon" v-else class="size-[55%] text-muted-foreground" aria-hidden="true" />
  </span>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import { Cloud, Database, FileSpreadsheet, Server, Warehouse } from '@lucide/vue';
import {
  siClickhouse,
  siCockroachlabs,
  siGooglebigquery,
  siGooglecloud,
  siMariadb,
  siMongodb,
  siMysql,
  siNeon,
  siPostgresql,
  siSnowflake,
  siSupabase,
  siTimescale,
  type SimpleIcon
} from 'simple-icons';
import { cn } from '@/lib/utils';
import { themeMode } from '@/composables/useAppTheme';

const props = withDefaults(defineProps<{ engine: string; /** Sans libellé, le logo est décoratif (le nom est écrit à côté). */ label?: string; size?: 'sm' | 'md' | 'lg' }>(), { size: 'md' });

// Logos officiels (simple-icons). Les produits absents de simple-icons (SQL Server, Oracle, Aurora/RDS, Azure,
// Redshift, YugabyteDB) gardent une icône neutre : on n'invente pas de logo.
const BRANDS: Record<string, SimpleIcon> = {
  postgresql: siPostgresql,
  supabase: siSupabase,
  neon: siNeon,
  'cloudsql-postgresql': siGooglecloud,
  timescaledb: siTimescale,
  cockroachdb: siCockroachlabs,
  mysql: siMysql,
  mariadb: siMariadb,
  snowflake: siSnowflake,
  bigquery: siGooglebigquery,
  clickhouse: siClickhouse,
  mongodb: siMongodb
};
const FALLBACKS: Record<string, Component> = {
  'aurora-postgresql': Cloud,
  'azure-postgresql': Cloud,
  redshift: Warehouse,
  sqlserver: Server,
  oracle: Server,
  file: FileSpreadsheet,
  csv: FileSpreadsheet,
  excel: FileSpreadsheet
};
const sizes = { sm: 'size-7', md: 'size-10', lg: 'size-12' };

const brand = computed(() => BRANDS[props.engine]);
const fallbackIcon = computed(() => FALLBACKS[props.engine] || Database);

/** Couleur de marque, sauf si elle se confond avec le fond (marques très sombres en thème sombre, très claires en clair). */
const fill = computed(() => {
  const hex = brand.value?.hex || '000000';
  // Luminance relative WCAG (composantes sRGB linéarisées).
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (themeMode.value === 'dark' && luminance < 0.05) return 'currentColor';
  if (themeMode.value === 'light' && luminance > 0.6) return 'currentColor';
  return `#${hex}`;
});
</script>
