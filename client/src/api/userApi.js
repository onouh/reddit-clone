import apiClient from './client.js';

export const userApi = {
  async getProfile(username) {
    const { data } = await apiClient.get(`/users/${encodeURIComponent(username)}`);
    return data; // { user }
  },

  async getUserPosts(username, params = {}) {
    const { data } = await apiClient.get(`/users/${encodeURIComponent(username)}/posts`, {
      params,
    });
    return data; // { items, pagination }
  },

  async getUserComments(username, params = {}) {
    const { data } = await apiClient.get(`/users/${encodeURIComponent(username)}/comments`, {
      params,
    });
    return data; // { items, pagination }
  },

  async getSavedPosts(params = {}) {
    const { data } = await apiClient.get('/users/me/saved', { params });
    return data; // { items, pagination }
  },

  async updateMe(payload) {
    const { data } = await apiClient.patch('/users/me', payload);
    return data; // { user }
  },
};

export default userApi;
