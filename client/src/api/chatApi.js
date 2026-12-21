import apiClient from './client.js';

export const chatApi = {
  async getConversations() {
    const { data } = await apiClient.get('/chat/conversations');
    return data; // { items } or { conversations }
  },

  async createOrGetConversation(recipientUsername) {
    const { data } = await apiClient.post('/chat/conversations', {
      recipientUsername,
    });
    return data; // { conversation }
  },

  async createGroupConversation({ name, participantUsernames }) {
    const { data } = await apiClient.post('/chat/conversations', {
      isGroup: true,
      name,
      participantUsernames,
    });
    return data; // { conversation }
  },

  async getMessages(conversationId, params = {}) {
    const { data } = await apiClient.get(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      { params },
    );
    return data; // { items, pagination } or { messages }
  },

  async sendImageMessage(conversationId, { file, body = '' } = {}) {
    const formData = new FormData();
    if (file) formData.append('image', file);
    if (typeof body === 'string' && body.trim()) {
      formData.append('body', body.trim());
    }
    const { data } = await apiClient.post(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      formData,
    );
    return data; // { message, conversation }
  },

  async markRead(conversationId) {
    const { data } = await apiClient.patch(
      `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    );
    return data;
  },
};

export default chatApi;
