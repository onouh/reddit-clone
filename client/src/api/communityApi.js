import apiClient from './client.js';

export const communityApi = {
  async list(params = {}) {
    const { data } = await apiClient.get('/communities', { params });
    return data; // { items, pagination }
  },

  async getByName(name) {
    const { data } = await apiClient.get(`/communities/${encodeURIComponent(name)}`);
    return data; // { community }
  },

  async create(payload) {
    const { data } = await apiClient.post('/communities', payload);
    return data; // { community }
  },

  async join(name) {
    const { data } = await apiClient.post(`/communities/${encodeURIComponent(name)}/join`);
    return data;
  },

  async leave(name) {
    const { data } = await apiClient.delete(`/communities/${encodeURIComponent(name)}/join`);
    return data;
  },

  async updateSettings(name, payload) {
    const { data } = await apiClient.patch(
      `/communities/${encodeURIComponent(name)}/settings`,
      payload,
    );
    return data; // { community }
  },

  async banUser(name, username) {
    const { data } = await apiClient.post(
      `/communities/${encodeURIComponent(name)}/mod/ban`,
      { username },
    );
    return data;
  },

  async unbanUser(name, username) {
    const { data } = await apiClient.delete(
      `/communities/${encodeURIComponent(name)}/mod/ban/${encodeURIComponent(username)}`,
    );
    return data;
  },
};

export default communityApi;
