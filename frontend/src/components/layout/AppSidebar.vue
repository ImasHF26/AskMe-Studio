<template>
  <Sidebar collapsible="icon" :side="locale === 'ar' ? 'right' : 'left'">
    <SidebarHeader>
      <RouterLink to="/workspace" class="flex h-10 items-center gap-2 px-1" aria-label="AskMe Studio">
        <img :src="iconSrc" alt="" class="size-7 shrink-0 rounded-md" />
        <span class="truncate font-semibold tracking-tight group-data-[collapsible=icon]:hidden">AskMe Studio</span>
      </RouterLink>
    </SidebarHeader>

    <SidebarContent>
      <SidebarGroup v-for="group in groups" :key="group.label">
        <SidebarGroupLabel>{{ group.label }}</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem v-for="item in group.items" :key="item.to">
            <SidebarMenuButton as-child :is-active="isActive(item.match)" :tooltip="item.label">
              <RouterLink :to="item.to">
                <component :is="item.icon" />
                <span>{{ item.label }}</span>
              </RouterLink>
            </SidebarMenuButton>
            <SidebarMenuSub v-if="item.children?.length">
              <SidebarMenuSubItem v-for="child in item.children" :key="child.to">
                <SidebarMenuSubButton as-child :is-active="route.path.startsWith(child.to)">
                  <RouterLink :to="child.to">
                    <span>{{ child.label }}</span>
                  </RouterLink>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            </SidebarMenuSub>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>

    <SidebarFooter>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <SidebarMenuButton size="lg" class="data-[state=open]:bg-sidebar-accent">
                <Avatar class="size-8 rounded-lg">
                  <AvatarFallback class="rounded-lg">{{ initials }}</AvatarFallback>
                </Avatar>
                <div class="grid flex-1 text-left text-sm leading-tight">
                  <span class="truncate font-medium">{{ auth.user?.email || t('app.notAuthenticated') }}</span>
                  <span class="truncate text-xs text-muted-foreground">{{ auth.user?.role }}</span>
                </div>
                <ChevronsUpDown class="ml-auto size-4" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" class="w-(--reka-dropdown-menu-trigger-width) min-w-56">
              <DropdownMenuItem @select="logout">
                <LogOut />
                {{ t('sidebar.logout') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
    <SidebarRail />
  </Sidebar>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import {
  Activity,
  Bot,
  ChartColumn,
  ChevronsUpDown,
  Database,
  FlaskConical,
  LogOut,
  MessageSquareText,
  Shapes,
  TableProperties,
  Users
} from '@lucide/vue';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail
} from '@/components/ui/sidebar';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuthStore } from '@/stores/auth.store';
import { useDashboardStore } from '@/stores/dashboard.store';
import { useDatasourceStore } from '@/stores/datasource.store';

interface NavItem {
  label: string;
  to: string;
  match: string;
  icon: Component;
  children?: Array<{ label: string; to: string }>;
}

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const auth = useAuthStore();
const dashboard = useDashboardStore();
const datasource = useDatasourceStore();

const iconSrc = '/assets/images/icon_charte_graphique_light.png';
const sourceId = computed(() => datasource.selectedId || 'default');
const initials = computed(() => (auth.user?.email || '?').slice(0, 2).toUpperCase());

const groups = computed<Array<{ label: string; items: NavItem[] }>>(() => {
  const list = [
    {
      label: t('sidebar.groupAsk'),
      items: [
        { label: t('sidebar.workspace'), to: '/workspace', match: '/workspace', icon: MessageSquareText },
        { label: t('sidebar.playground'), to: '/playground', match: '/playground', icon: FlaskConical },
        {
          label: t('sidebar.dashboards'),
          to: '/dashboards',
          match: '/dashboards',
          icon: ChartColumn,
          children: dashboard.items.slice(0, 5).map((item) => ({ label: item.name, to: `/dashboards/${item.id}/edit` }))
        }
      ]
    },
    {
      label: t('sidebar.groupData'),
      items: [
        { label: t('sidebar.dataSources'), to: '/datasources', match: '/datasources', icon: Database },
        { label: t('sidebar.datasetExplorer'), to: `/datasets/${sourceId.value}`, match: '/datasets', icon: TableProperties },
        { label: t('sidebar.semanticLayer'), to: `/semantic/${sourceId.value}`, match: '/semantic', icon: Shapes }
      ]
    }
  ];
  if (auth.user?.role === 'Admin') {
    list.push({
      label: t('sidebar.groupAdmin'),
      items: [
        { label: t('sidebar.monitoring'), to: '/monitoring', match: '/monitoring', icon: Activity },
        { label: t('sidebar.users'), to: '/admin/users', match: '/admin/users', icon: Users },
        { label: t('sidebar.llm'), to: '/admin/llm', match: '/admin/llm', icon: Bot }
      ]
    });
  }
  return list;
});

const isActive = (prefix: string) => route.path.startsWith(prefix);

const logout = async () => {
  auth.logout();
  await router.push('/auth/login');
};
</script>
