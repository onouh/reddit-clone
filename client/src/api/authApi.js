import apiClient, { performSingleFlightRefresh } from './client.js';

export const authApi = {
  async providers() {
    const { data } = await apiClient.get('/auth/oauth/providers');
    return data.providers;
  },

  async register({ username, email, password, displayName }) {
    const payload = { username, email, password };
    if (displayName !== undefined) payload.displayName = displayName;
    const { data } = await apiClient.post('/auth/register', payload);
    return data; // { user, token }
  },

  async login({ identifier, username, email, password }) {
    const payload = { password };
    if (identifier !== undefined) {
      payload.identifier = identifier;
      if (identifier.includes('@')) {
        payload.email = identifier;
      } else {
        payload.username = identifier;
      }
    }
    if (email !== undefined) payload.email = email;
    if (username !== undefined) payload.username = username;
    const { data } = await apiClient.post('/auth/login', payload);
    return data; // { user, token }
  },

  async refresh() {
    return performSingleFlightRefresh(); // { user, token, joinedCommunities, moderatedCommunities, savedPostIds }
  },

  async logout() {
    const { data } = await apiClient.post('/auth/logout');
    return data; // { ok: true }
  },

  async me() {
    const { data } = await apiClient.get('/auth/me');
    return data; // { user, joinedCommunities, moderatedCommunities, savedPostIds }
  },
};

export default authApi;
