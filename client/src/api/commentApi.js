import apiClient from './client.js';

export const commentApi = {
  async listByPost(postId, { sort = 'best' } = {}) {
    const { data } = await apiClient.get(`/posts/${encodeURIComponent(postId)}/comments`, {
      params: { sort },
    });
    return data; // { comments }
  },

  async create(postId, { body, parentCommentId = null }) {
    const payload = { body };
    if (parentCommentId) {
      payload.parentCommentId = parentCommentId;
    }
    const { data } = await apiClient.post(`/posts/${encodeURIComponent(postId)}/comments`, payload);
    return data; // { comment }
  },

  async update(id, { body }) {
    const { data } = await apiClient.patch(`/comments/${encodeURIComponent(id)}`, { body });
    return data; // { comment }
  },

  async deleteByAuthor(id) {
    const { data } = await apiClient.delete(`/comments/${encodeURIComponent(id)}`);
    return data;
  },

  async removeAsMod(id, reason) {
    const body = reason ? { reason } : {};
    const { data } = await apiClient.post(`/comments/${encodeURIComponent(id)}/remove`, body);
    return data; // { comment }
  },
};

export default commentApi;
