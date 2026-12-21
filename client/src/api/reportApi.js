import apiClient from './client.js';

export const reportApi = {
  async create(payload) {
    const { data } = await apiClient.post('/reports', payload);
    return data; // { report }
  },

  async listByCommunity(name, params = {}) {
    const { data } = await apiClient.get(
      `/communities/${encodeURIComponent(name)}/mod/reports`,
      { params },
    );
    return data; // { items, pagination }
  },

  async resolve(name, reportId, payload) {
    const { data } = await apiClient.patch(
      `/communities/${encodeURIComponent(name)}/mod/reports/${encodeURIComponent(reportId)}`,
      payload,
    );
    return data; // { report }
  },

  async assist(name, reportId) {
    const { data } = await apiClient.post(
      `/communities/${encodeURIComponent(name)}/mod/reports/${encodeURIComponent(reportId)}/assist`,
    );
    return data; // { assist, provider, cached }
  },
};

export default reportApi;
