import axios from 'axios';
import { readEventStream } from './sse';

const resolveDefaultBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    // Même protocole que la page : en HTTPS, un appel http:// serait bloqué (contenu mixte).
    return `${window.location.protocol}//${window.location.hostname}:8080/api/v1`;
  }
  return 'http://127.0.0.2:8080/api/v1';
};

const baseURL = import.meta.env.VITE_API_BASE_URL || resolveDefaultBaseUrl();
export const TOKEN_KEY = 'askme_access_token';
export const REFRESH_TOKEN_KEY = 'askme_refresh_token';
export const AUTH_UNAUTHORIZED_EVENT = 'askme:unauthorized';
/** Préfixe des conversations mises en cache localement (purgées à la déconnexion). */
export const SESSION_MESSAGES_PREFIX = 'askme_chat_messages_';

export const apiClient = axios.create({
  baseURL,
  timeout: 90000
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/** Le serveur a répondu et refuse la demande ; une panne, un délai dépassé ou un 5xx ne dit rien de la session. */
export const isRejected = (error: unknown) => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
};

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/register') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
      if (!refreshToken) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_TOKEN_KEY);
        window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post(`${baseURL}/auth/refresh`, {
          refreshToken
        });

        const newAccessToken = data.accessToken;
        const newRefreshToken = data.refreshToken;

        localStorage.setItem(TOKEN_KEY, newAccessToken);
        if (newRefreshToken) {
          localStorage.setItem(REFRESH_TOKEN_KEY, newRefreshToken);
        }

        apiClient.defaults.headers.common.Authorization = `Bearer ${newAccessToken}`;
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;

        processQueue(null, newAccessToken);
        return apiClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        if (!isRejected(refreshError)) return Promise.reject(refreshError);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_TOKEN_KEY);
        window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    if (axios.isAxiosError(error) && error.response?.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
    }

    return Promise.reject(error);
  }
);

export type PipelineStep = { graph: string; node: string; durationMs: number };

/**
 * POST sur la variante `/stream` d'une route du pipeline : `onStep` reçoit chaque étape au fil de l'eau.
 * Si le flux ne s'ouvre pas (401, réseau, ancien backend), repli sur le POST classique — rien n'a été exécuté côté serveur.
 */
export async function postWithSteps<T>(url: string, body: unknown, onStep: (step: PipelineStep) => void): Promise<{ data: T }> {
  const token = localStorage.getItem(TOKEN_KEY);
  let response: Response | undefined;
  try {
    response = await fetch(`${baseURL}${url}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body)
    });
  } catch {
    response = undefined;
  }
  if (!response?.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    return apiClient.post<T>(url, body);
  }

  let result: T | undefined;
  let failure: { status: number; message: string } | undefined;
  await readEventStream(response.body, ({ event, data }) => {
    if (event === 'step') onStep(data as PipelineStep);
    else if (event === 'result') result = data as T;
    else if (event === 'error') failure = data as { status: number; message: string };
  });
  // Même forme qu'une erreur axios, pour que les appelants gardent leurs messages par code HTTP.
  if (failure) throw Object.assign(new Error(failure.message), { response: { status: failure.status, data: { message: failure.message } } });
  if (result === undefined) throw Object.assign(new Error('Flux interrompu avant le résultat.'), { code: 'ECONNABORTED' });
  return { data: result };
}
