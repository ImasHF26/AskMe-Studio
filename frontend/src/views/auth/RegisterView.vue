<template>
  <AuthLayout>
    <div class="space-y-1.5">
      <h2 class="text-2xl font-semibold tracking-tight">Créer un compte</h2>
      <p class="text-sm text-muted-foreground">Commencez à interroger vos données</p>
    </div>

    <form class="grid gap-4" @submit.prevent="submit">
      <div class="grid gap-2">
        <Label for="fullName">Nom complet</Label>
        <Input id="fullName" v-model="fullName" autocomplete="name" required />
      </div>
      <div class="grid gap-2">
        <Label for="email">Adresse e-mail</Label>
        <Input id="email" v-model="email" type="email" autocomplete="email" required />
      </div>
      <div class="grid gap-2">
        <Label for="password">Mot de passe</Label>
        <Input id="password" v-model="password" type="password" autocomplete="new-password" required />
      </div>

      <Alert v-if="auth.error" variant="destructive">
        <AlertCircle />
        <AlertDescription>{{ auth.error }}</AlertDescription>
      </Alert>

      <Button type="submit" class="w-full" :disabled="auth.loading">
        <Loader2 v-if="auth.loading" class="animate-spin" />
        Créer le compte
      </Button>
    </form>

    <p class="text-center text-sm text-muted-foreground">
      Déjà inscrit ?
      <RouterLink to="/auth/login" class="font-medium text-foreground underline-offset-4 hover:underline">Se connecter</RouterLink>
    </p>
  </AuthLayout>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { AlertCircle, Loader2 } from '@lucide/vue';
import AuthLayout from '@/components/layout/AuthLayout.vue';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/stores/auth.store';

const auth = useAuthStore();
const router = useRouter();

const fullName = ref('');
const email = ref('');
const password = ref('');

const submit = async () => {
  if (!fullName.value || !email.value || !password.value) return;
  try {
    await auth.register(fullName.value, email.value, password.value);
    await router.push('/workspace');
  } catch {
    // L'erreur est affichée depuis le store.
  }
};
</script>
