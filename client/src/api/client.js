import axios from 'axios';

// In-memory access token storage — NEVER persisted to localStorage/sessionStorage
let inMemoryAccessToken = null;
let unauthorizedHandler = null;
let refreshPromise = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : null;
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setAccessToken(token) {
  inMemoryAccessToken = typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function clearAccessToken() {
  inMemoryAccessToken = null;
}

// Backwards-compatible in-memory aliases (zero localStorage access)
export const getStoredToken = getAccessToken;
export const setStoredToken = setAccessToken;
export const clearStoredToken = clearAccessToken;

export function extractApiError(err, fallback = 'Something went wrong. Please try again.') {
  const apiError = err?.response?.data?.error;
  if (apiError && typeof apiError.message === 'string' && apiError.message.trim()) {
    return apiError.message;
  }
  if (typeof err?.response?.data?.message === 'string' && err.response.data.message.trim()) {
    return err.response.data.message;
  }
  if (typeof err?.message === 'string' && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

const apiClient = axios.create({
  baseURL: '/api',
  timeout: 20000,
  withCredentials: true,
});

// Separate bare client for refresh requests to avoid interceptor recursion
const refreshClient = axios.create({
  baseURL: '/api',
  timeout: 15000,
  withCredentials: true,
});

export function performSingleFlightRefresh() {
  if (!refreshPromise) {
    refreshPromise = refreshClient
      .post('/auth/refresh')
      .then((response) => {
        const nextToken = response?.data?.token || null;
        setAccessToken(nextToken);
        return response.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

const AUTH_BYPASS_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

function shouldSkipRefresh(url = '') {
  return AUTH_BYPASS_PATHS.some((path) => url.includes(path));
}

apiClient.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const originalRequest = error?.config;
    const url = originalRequest?.url || '';

    if (
      status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      shouldSkipRefresh(url)
    ) {
      return Promise.reject(error);
    }

    // Attempt silent refresh only if we had an active session token
    if (!getAccessToken()) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      const data = await performSingleFlightRefresh();
      const nextToken = data?.token;
      if (!nextToken) {
        clearAccessToken();
        if (unauthorizedHandler) unauthorizedHandler(error);
        return Promise.reject(error);
      }
      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${nextToken}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      clearAccessToken();
      if (unauthorizedHandler) {
        unauthorizedHandler(refreshError);
      }
      return Promise.reject(refreshError);
    }
  },
);

export default apiClient;
