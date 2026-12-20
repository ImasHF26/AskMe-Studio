<template>
  <AuthLayout>
    <div class="space-y-1.5">
      <h2 class="text-2xl font-semibold tracking-tight">Connexion</h2>
      <p class="text-sm text-muted-foreground">Accédez à votre espace AskMe Studio</p>
    </div>

    <form class="grid gap-4" @submit.prevent="submit">
      <div class="grid gap-2">
        <Label for="email">Adresse e-mail</Label>
        <Input id="email" v-model="email" type="email" autocomplete="email" required />
      </div>
      <div class="grid gap-2">
        <Label for="password">Mot de passe</Label>
        <div class="relative">
          <Input
            id="password"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="current-password"
            class="pr-10"
            required
          />
          <button
            type="button"
            class="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
            :aria-label="showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
            @click="showPassword = !showPassword"
          >
            <EyeOff v-if="showPassword" class="size-4" />
            <Eye v-else class="size-4" />
          </button>
        </div>
      </div>

      <button
        v-if="demoAccount"
        type="button"
        class="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-left text-xs text-muted-foreground hover:bg-muted"
        @click="fillDemo"
      >
        <Info class="size-4 shrink-0" />
        <span>Compte démo : <strong class="text-foreground">{{ demoAccount.email }}</strong> (cliquer pour remplir)</span>
      </button>

      <Alert v-if="auth.error" variant="destructive">
        <AlertCircle />
        <AlertDescription>{{ auth.error }}</AlertDescription>
      </Alert>

      <Button type="submit" class="w-full" :disabled="!canSubmit || auth.loading">
        <Loader2 v-if="auth.loading" class="animate-spin" />
        Se connecter
      </Button>
    </form>

    <p class="text-center text-sm text-muted-foreground">
      Pas encore de compte ?
      <RouterLink to="/auth/register" class="font-medium text-foreground underline-offset-4 hover:underline">Créer un compte</RouterLink>
    </p>
  </AuthLayout>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { AlertCircle, Eye, EyeOff, Info, Loader2 } from '@lucide/vue';
import AuthLayout from '@/components/layout/AuthLayout.vue';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/stores/auth.store';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

// Compte démo affiché seulement s'il est configuré (VITE_DEMO_EMAIL / VITE_DEMO_PASSWORD), jamais codé en dur.
const demoAccount =
  import.meta.env.VITE_DEMO_EMAIL && import.meta.env.VITE_DEMO_PASSWORD
    ? { email: String(import.meta.env.VITE_DEMO_EMAIL), password: String(import.meta.env.VITE_DEMO_PASSWORD) }
    : null;

const email = ref('');
const password = ref('');
const showPassword = ref(false);

const canSubmit = computed(() => Boolean(email.value && password.value));

const fillDemo = () => {
  if (!demoAccount) return;
  email.value = demoAccount.email;
  password.value = demoAccount.password;
};

const submit = async () => {
  if (!canSubmit.value) return;
  try {
    await auth.login(email.value, password.value);
    const redirect = Array.isArray(route.query.redirect) ? route.query.redirect[0] : route.query.redirect;
    await router.push(redirect || '/workspace');
  } catch {
    // L'erreur est affichée depuis le store.
  }
};
</script>
