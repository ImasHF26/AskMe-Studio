<template>
  <div class="users-admin-view">
    <div class="view-header">
      <div>
        <h2>Utilisateurs & rôles</h2>
        <p class="text-subtitle">
          Créez des comptes, attribuez les rôles et désactivez un accès. Tout changement de rôle, de statut ou de mot de
          passe coupe immédiatement les sessions du compte concerné.
        </p>
      </div>
      <div class="header-actions">
        <UiBtn prepend-icon="mdi-refresh" variant="tonal" size="small" :loading="loading" @click="loadUsers">Actualiser</UiBtn>
        <UiBtn prepend-icon="mdi-account-plus" color="primary" size="small" @click="openCreate">Nouvel utilisateur</UiBtn>
      </div>
    </div>

    <UiAlert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = ''">
      {{ error }}
    </UiAlert>
    <UiAlert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = ''">
      {{ notice }}
    </UiAlert>

    <UiCard class="users-card" variant="flat">
      <UiTable density="comfortable">
        <thead>
          <tr>
            <th>Utilisateur</th>
            <th style="width: 190px">Rôle</th>
            <th style="width: 120px">Actif</th>
            <th style="width: 150px">Créé le</th>
            <th style="width: 120px" class="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="user in users" :key="user.id" :class="{ 'inactive-row': !user.isActive }">
            <td>
              <div class="user-name">
                {{ user.fullName }}
                <UiChip v-if="user.id === auth.user?.id" size="x-small" color="primary" variant="tonal" class="ml-2">Vous</UiChip>
              </div>
              <div class="user-email">{{ user.email }}</div>
            </td>
            <td>
              <UiSelect
                :model-value="user.role"
                :items="roleItems"
                density="compact"
                variant="outlined"
                hide-details
                :disabled="user.id === auth.user?.id || busyId === user.id"
                :aria-label="`Rôle de ${user.email}`"
                @update:model-value="(role) => updateUser(user, { role })"
              />
            </td>
            <td>
              <UiSwitch
                :model-value="user.isActive"
                color="primary"
                density="compact"
                hide-details
                inset
                :disabled="user.id === auth.user?.id || busyId === user.id"
                :aria-label="`Compte de ${user.email} actif`"
                @update:model-value="(isActive) => updateUser(user, { isActive: Boolean(isActive) })"
              />
            </td>
            <td class="text-xs">{{ formatDate(user.createdAt) }}</td>
            <td class="text-right">
              <UiBtn
                icon="mdi-lock-reset"
                variant="text"
                size="small"
                :aria-label="`Réinitialiser le mot de passe de ${user.email}`"
                @click="openReset(user)"
              />
              <UiBtn
                icon="mdi-delete-outline"
                variant="text"
                size="small"
                color="error"
                :disabled="user.id === auth.user?.id"
                :aria-label="`Supprimer ${user.email}`"
                @click="toDelete = user"
              />
            </td>
          </tr>
          <tr v-if="!loading && !users.length">
            <td colspan="5" class="text-center text-muted-foreground py-6">Aucun utilisateur.</td>
          </tr>
        </tbody>
      </UiTable>
    </UiCard>

    <div class="roles-help">
      <strong>Admin</strong> : tout, dont la gestion des utilisateurs, le monitoring et le SQL écrit à la main ·
      <strong>Analyst</strong> : sources, couche sémantique, questions et dashboards ·
      <strong>Viewer</strong> : consultation.
    </div>

    <!-- Création -->
    <UiDialog v-model="createOpen" max-width="480">
      <UiCard title="Nouvel utilisateur">
        <UiCardText>
          <form @submit.prevent="createUser">
            <UiTextField v-model="draft.fullName" label="Nom complet" :rules="[required]" autocomplete="off" />
            <UiTextField v-model="draft.email" label="Email" type="email" :rules="[required, validEmail]" autocomplete="off" />
            <UiTextField
              v-model="draft.password"
              label="Mot de passe initial"
              :type="showPassword ? 'text' : 'password'"
              :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
              :rules="[minPassword]"
              autocomplete="new-password"
              @click:append-inner="showPassword = !showPassword"
            />
            <UiSelect v-model="draft.role" :items="roleItems" label="Rôle" />
          </form>
        </UiCardText>
        <UiCardActions>
          <UiSpacer />
          <UiBtn variant="text" @click="createOpen = false">Annuler</UiBtn>
          <UiBtn color="primary" :loading="saving" @click="createUser">Créer</UiBtn>
        </UiCardActions>
      </UiCard>
    </UiDialog>

    <!-- Réinitialisation du mot de passe -->
    <UiDialog v-model="resetOpen" max-width="440">
      <UiCard :title="`Nouveau mot de passe — ${resetTarget?.email || ''}`">
        <UiCardText>
          <UiTextField
            v-model="newPassword"
            label="Nouveau mot de passe"
            :type="showPassword ? 'text' : 'password'"
            :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
            :rules="[minPassword]"
            autocomplete="new-password"
            @click:append-inner="showPassword = !showPassword"
          />
          <div class="text-xs text-muted-foreground">Les sessions ouvertes de ce compte seront fermées.</div>
        </UiCardText>
        <UiCardActions>
          <UiSpacer />
          <UiBtn variant="text" @click="resetOpen = false">Annuler</UiBtn>
          <UiBtn color="primary" :loading="saving" :disabled="newPassword.length < 8" @click="resetPassword">Enregistrer</UiBtn>
        </UiCardActions>
      </UiCard>
    </UiDialog>

    <!-- Suppression -->
    <UiDialog :model-value="Boolean(toDelete)" max-width="440" @update:model-value="(open) => !open && (toDelete = null)">
      <UiCard title="Supprimer ce compte ?">
        <UiCardText>
          <strong>{{ toDelete?.email }}</strong> sera supprimé avec ses sources de données, conversations et historiques.
          Pour simplement bloquer l'accès, préférez « Actif » = non.
        </UiCardText>
        <UiCardActions>
          <UiSpacer />
          <UiBtn variant="text" @click="toDelete = null">Annuler</UiBtn>
          <UiBtn color="error" :loading="saving" @click="deleteUser">Supprimer</UiBtn>
        </UiCardActions>
      </UiCard>
    </UiDialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { apiClient } from '../../services/api/client';
import { useAuthStore } from '../../stores/auth.store';
import type { UserRole } from '../../types';

interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

const auth = useAuthStore();
const roleItems: UserRole[] = ['Admin', 'Analyst', 'Viewer'];

const users = ref<ManagedUser[]>([]);
const loading = ref(false);
const saving = ref(false);
const busyId = ref('');
const error = ref('');
const notice = ref('');
const showPassword = ref(false);

const createOpen = ref(false);
const draft = reactive({ fullName: '', email: '', password: '', role: 'Analyst' as UserRole });

const resetOpen = ref(false);
const resetTarget = ref<ManagedUser | null>(null);
const newPassword = ref('');
const toDelete = ref<ManagedUser | null>(null);

const required = (value: string) => Boolean(String(value || '').trim()) || 'Champ requis';
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || 'Email invalide';
const minPassword = (value: string) => String(value || '').length >= 8 || '8 caractères minimum';

const errorMessage = (err: unknown) => {
  const message = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || 'Opération impossible.';
};

const formatDate = (value: string) => new Date(value).toLocaleDateString('fr-FR');

async function loadUsers() {
  loading.value = true;
  error.value = '';
  try {
    users.value = (await apiClient.get<ManagedUser[]>('/users')).data;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  Object.assign(draft, { fullName: '', email: '', password: '', role: 'Analyst' });
  showPassword.value = false;
  createOpen.value = true;
}

async function createUser() {
  const checks = [required(draft.fullName), required(draft.email), validEmail(draft.email), minPassword(draft.password)];
  if (checks.some((result) => result !== true)) return;
  saving.value = true;
  try {
    const created = (await apiClient.post<ManagedUser>('/users', { ...draft })).data;
    users.value.push(created);
    notice.value = `Compte ${created.email} créé (${created.role}).`;
    createOpen.value = false;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

async function updateUser(user: ManagedUser, patch: Partial<Pick<ManagedUser, 'role' | 'isActive'>>) {
  busyId.value = user.id;
  error.value = '';
  try {
    const updated = (await apiClient.patch<ManagedUser>(`/users/${user.id}`, patch)).data;
    Object.assign(user, updated);
    notice.value = `${updated.email} : ${updated.role}, ${updated.isActive ? 'actif' : 'désactivé'}.`;
  } catch (err) {
    error.value = errorMessage(err);
    await loadUsers(); // remet l'affichage en accord avec le serveur
  } finally {
    busyId.value = '';
  }
}

function openReset(user: ManagedUser) {
  resetTarget.value = user;
  newPassword.value = '';
  showPassword.value = false;
  resetOpen.value = true;
}

async function resetPassword() {
  if (!resetTarget.value) return;
  saving.value = true;
  try {
    await apiClient.post(`/users/${resetTarget.value.id}/reset-password`, { password: newPassword.value });
    notice.value = `Mot de passe de ${resetTarget.value.email} modifié.`;
    resetOpen.value = false;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

async function deleteUser() {
  if (!toDelete.value) return;
  saving.value = true;
  try {
    await apiClient.delete(`/users/${toDelete.value.id}`);
    users.value = users.value.filter((user) => user.id !== toDelete.value?.id);
    notice.value = `Compte ${toDelete.value.email} supprimé.`;
    toDelete.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

onMounted(loadUsers);
</script>

<style scoped>
.users-admin-view {
  max-width: 1100px;
  margin: 0 auto;
}

.view-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
  flex-wrap: wrap;
  gap: 12px;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.text-subtitle {
  max-width: 640px;
}

.users-card {
  background: var(--askme-card-bg, #1e293b);
  border: 1px solid var(--askme-border, rgba(255, 255, 255, 0.08));
  border-radius: 12px;
  overflow: hidden;
}

.user-name {
  font-weight: 600;
}

.user-email {
  font-size: 12px;
  opacity: 0.7;
}

.inactive-row {
  opacity: 0.55;
}

.roles-help {
  margin-top: 16px;
  font-size: 12px;
  opacity: 0.75;
}
</style>
