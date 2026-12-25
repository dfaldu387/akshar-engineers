import type { SystemInfo } from '@akshar/shared';
import { api } from '../lib/api';

export const settingsService = {
  system: () => api.get<SystemInfo>('/settings/system'),
};
