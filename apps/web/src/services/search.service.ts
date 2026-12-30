import type { SearchGroup } from '@akshar/shared';
import { api } from '../lib/api';

export const searchService = {
  find: async (q: string) => (await api.get<SearchGroup[]>('/search', { q })).data,
};
