import apiClient from './client.js';

export const voteApi = {
  async cast({ targetType, targetId, value }) {
    const { data } = await apiClient.post('/votes', {
      targetType, // 'Post' | 'Comment'
      targetId,
      mode: 'set',
      value, // 1 | -1 | 0
    });
    return data; // { targetType, targetId, score, userVote }
  },
};

export default voteApi;
