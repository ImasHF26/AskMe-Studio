<template>
  <SidebarProvider :default-open="sidebarOpen" @update:open="saveSidebar">
    <AppSidebar />
    <SidebarInset class="flex h-svh min-w-0 flex-col overflow-hidden">
      <header class="flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
        <SidebarTrigger class="-ml-1" />
        <Separator orientation="vertical" class="mr-1 h-4!" />
        <h1 class="truncate text-sm font-medium">{{ pageTitle }}</h1>

        <div class="ml-auto flex items-center gap-1.5">
          <Badge v-if="datasource.selected" variant="secondary" class="hidden max-w-48 truncate sm:inline-flex">
            <Database class="size-3" />
            {{ datasource.selected.name }}
          </Badge>

          <Button variant="ghost" size="icon" :aria-label="themeLabel" :title="themeLabel" @click="theme.toggle">
            <Sun v-if="theme.mode.value === 'dark'" />
            <Moon v-else />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button variant="ghost" size="sm" :aria-label="t('app.language')">
                <Languages />
                {{ activeLocaleLabel }}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem v-for="option in localeOptions" :key="option.value" @select="setLocale(option.value)">
                <span class="w-6 text-xs text-muted-foreground">{{ option.shortLabel }}</span>
                {{ option.label }}
                <Check v-if="locale === option.value" class="ml-auto" />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button size="sm" as-child>
            <RouterLink to="/datasources"><Plus /> {{ t('app.newSource') }}</RouterLink>
          </Button>
        </div>
      </header>

      <main class="min-h-0 flex-1 overflow-auto" :class="isDashboardBuilder ? '' : 'p-4 md:p-6'">
        <slot />
      </main>
    </SidebarInset>
  </SidebarProvider>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute } from 'vue-router';
import { Check, Database, Languages, Moon, Plus, Sun } from '@lucide/vue';
import { localeOptions, setLocale } from '@/app/i18n';
import AppSidebar from './AppSidebar.vue';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAppTheme } from '@/composables/useAppTheme';
import { useDatasourceStore } from '@/stores/datasource.store';
import { useDashboardStore } from '@/stores/dashboard.store';

const route = useRoute();
const { locale, t } = useI18n();
const theme = useAppTheme();
const datasource = useDatasourceStore();
const dashboard = useDashboardStore();

const SIDEBAR_PINNED_KEY = 'askme_sidebar_pinned';
const sidebarOpen = localStorage.getItem(SIDEBAR_PINNED_KEY) !== 'false';
const saveSidebar = (open: boolean) => localStorage.setItem(SIDEBAR_PINNED_KEY, String(open));

const pageTitle = computed(() => {
  if (route.path.startsWith('/datasources')) return t('pages.datasources');
  if (route.path.startsWith('/datasets')) return t('pages.datasets');
  if (route.path.startsWith('/semantic')) return t('pages.semantic');
  if (route.path.startsWith('/dashboards')) return t('pages.dashboards');
  if (route.path.startsWith('/playground')) return t('pages.playground');
  if (route.path.startsWith('/monitoring')) return t('sidebar.monitoring');
  if (route.path.startsWith('/admin/users')) return t('sidebar.users');
  if (route.path.startsWith('/admin/llm')) return t('sidebar.llm');
  return t('pages.workspace');
});

const isDashboardBuilder = computed(() => /^\/dashboards\/[^/]+\/(edit|view)$/.test(route.path));
const themeLabel = computed(() => (theme.mode.value === 'dark' ? t('theme.light') : t('theme.dark')));
const activeLocaleLabel = computed(() => localeOptions.find((option) => option.value === locale.value)?.shortLabel || 'FR');

onMounted(async () => {
  if (!datasource.items.length) await datasource.fetchAll();
  if (!dashboard.items.length) await dashboard.fetchAll();
});
</script>
