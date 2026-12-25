import type { PermissionItem } from '@akshar/shared';
import { api } from '../lib/api';

export interface PermissionGroup {
  module: string;
  category: string;
  permissions: PermissionItem[];
}

export const permissionsService = {
  grouped: () => api.get<PermissionGroup[]>('/permissions/grouped'),
  flat: () => api.get<PermissionItem[]>('/permissions'),
};
