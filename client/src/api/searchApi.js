import apiClient from './client.js';

export const searchApi = {
  async search({ q = '', type = 'all', community = '', page = 1, limit = 10 } = {}) {
    const params = { q, type, page, limit };
    if (community) params.community = community;
    const { data } = await apiClient.get('/search', { params });
    return data;
  },
};

export default searchApi;
