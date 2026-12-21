import apiClient from './client.js';

export const postApi = {
  async getFeed({ feed = 'popular', sort = 'hot', page = 1, limit = 10 } = {}) {
    const { data } = await apiClient.get('/posts/feed', {
      params: { feed, sort, page, limit },
    });
    return data; // { items, pagination }
  },

  async getCommunityPosts(name, { sort = 'hot', page = 1, limit = 10 } = {}) {
    const { data } = await apiClient.get(`/communities/${encodeURIComponent(name)}/posts`, {
      params: { sort, page, limit },
    });
    return data; // { items, pagination }
  },

  async getById(id) {
    const { data } = await apiClient.get(`/posts/${encodeURIComponent(id)}`);
    return data; // { post }
  },

  async create(payload) {
    const { data } = await apiClient.post('/posts', payload);
    return data; // { post }
  },

  async update(id, payload) {
    const { data } = await apiClient.patch(`/posts/${encodeURIComponent(id)}`, payload);
    return data; // { post }
  },

  async removeByAuthor(id) {
    const { data } = await apiClient.delete(`/posts/${encodeURIComponent(id)}`);
    return data;
  },

  async removeAsMod(id, reason) {
    const body = reason ? { reason } : {};
    const { data } = await apiClient.post(`/posts/${encodeURIComponent(id)}/remove`, body);
    return data; // { post }
  },

  async toggleSave(id) {
    const { data } = await apiClient.post(`/posts/${encodeURIComponent(id)}/save`);
    return data; // { postId, isSaved }
  },

  async summarize(id) {
    const { data } = await apiClient.post(`/posts/${encodeURIComponent(id)}/summarize`);
    return data; // { postId, summary, cached, generatedAt, provider, model }
  },

  async summarizeThread(id) {
    const { data } = await apiClient.post(
      `/posts/${encodeURIComponent(id)}/summarize-thread`,
    );
    return data; // { postId, summary, cached, generatedAt, provider, model }
  },
};

export default postApi;
