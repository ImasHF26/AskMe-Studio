import { defineStore } from 'pinia';
import { apiClient, REFRESH_TOKEN_KEY, SESSION_MESSAGES_PREFIX, TOKEN_KEY } from '../services/api/client';
import type { UserRole } from '../types';
import { useCopilotStore } from './copilot.store';
import { resetAskMeSessionId } from '../utils/askmeSession';

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

interface AuthResponse {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    accessToken: localStorage.getItem(TOKEN_KEY) || '',
    refreshToken: localStorage.getItem(REFRESH_TOKEN_KEY) || '',
    user: null as AuthUser | null,
    loading: false,
    initialized: false,
    error: '' as string
  }),
  getters: {
    isAuthenticated(state): boolean {
      return Boolean(state.accessToken);
    }
  },
  actions: {
    setTokens(accessToken: string, refreshToken?: string) {
      this.accessToken = accessToken;
      if (accessToken) {
        localStorage.setItem(TOKEN_KEY, accessToken);
      } else {
        localStorage.removeItem(TOKEN_KEY);
      }

      if (refreshToken !== undefined) {
        this.refreshToken = refreshToken;
        if (refreshToken) {
          localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
        } else {
          localStorage.removeItem(REFRESH_TOKEN_KEY);
        }
      }
    },

    setToken(token: string) {
      this.setTokens(token);
    },

    async bootstrap() {
      if (!this.accessToken) {
        this.initialized = true;
        return;
      }

      try {
        const response = await apiClient.get<AuthUser>('/auth/me');
        this.user = response.data;
      } catch (error) {
        this.logout();
      } finally {
        this.initialized = true;
      }
    },

    async login(email: string, password: string) {
      this.loading = true;
      this.error = '';
      try {
        const response = await apiClient.post<AuthResponse>('/auth/login', { email, password });
        this.setTokens(response.data.accessToken, response.data.refreshToken);
        this.user = response.data.user;
      } catch (error) {
        this.error = 'Invalid credentials.';
        throw error;
      } finally {
        this.loading = false;
      }
    },

    async register(fullName: string, email: string, password: string) {
      this.loading = true;
      this.error = '';
      try {
        const response = await apiClient.post<AuthResponse>('/auth/register', {
          fullName,
          email,
          password
        });
        this.setTokens(response.data.accessToken, response.data.refreshToken);
        this.user = response.data.user;
      } catch (error) {
        this.error = 'Unable to register with this email.';
        throw error;
      } finally {
        this.loading = false;
      }
    },

    logout() {
      // Révocation côté serveur (best effort) : le refresh token volé ne servira plus.
      if (this.refreshToken) {
        void apiClient.post('/auth/logout', { refreshToken: this.refreshToken }).catch(() => undefined);
      }
      // Les conversations en cache contiennent des résultats de requêtes : rien ne doit rester pour le prochain utilisateur.
      Object.keys(localStorage)
        .filter((key) => key.startsWith(SESSION_MESSAGES_PREFIX))
        .forEach((key) => localStorage.removeItem(key));
      useCopilotStore().$reset();
      resetAskMeSessionId();
      this.setTokens('', '');
      this.user = null;
      this.error = '';
    }
  }
});
