import apiClient from './client.js';

export const notificationApi = {
  async list(params = {}) {
    const { data } = await apiClient.get('/notifications', { params });
    return data; // { items, unreadCount, pagination }
  },

  async markRead(id) {
    const { data } = await apiClient.patch(
      `/notifications/${encodeURIComponent(id)}/read`,
    );
    return data; // { notification, unreadCount }
  },

  async markAllRead() {
    const { data } = await apiClient.patch('/notifications/read-all');
    return data; // { ok: true, unreadCount: 0 }
  },
};

export default notificationApi;
