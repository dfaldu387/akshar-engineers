import type {
  AdminProfile,
  ChangePasswordInput,
  LoginHistoryItem,
  PaginationMeta,
  ProfileUpdateInput,
  SessionItem,
} from '@akshar/shared';
import { api } from '../lib/api';

export const profileService = {
  get: () => api.get<AdminProfile>('/profile'),
  update: (input: ProfileUpdateInput) => api.patch<AdminProfile>('/profile', input),
  changePassword: (input: ChangePasswordInput) => api.patch<{ message: string }>('/profile/password', input),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('avatar', file);
    return api.upload<AdminProfile>('/profile/avatar', form);
  },
  removeAvatar: () => api.delete<AdminProfile>('/profile/avatar'),
  sessions: () => api.get<SessionItem[]>('/profile/sessions'),
  revokeSession: (id: string) => api.delete<{ revoked: true }>(`/profile/sessions/${id}`),
  logoutOthers: () => api.post<{ revoked: number }>('/profile/sessions/logout-others'),
  loginHistory: (params: { page: number; pageSize: number; sortBy?: string; sortDir?: 'asc' | 'desc' }) =>
    api.get<LoginHistoryItem[]>('/profile/login-history', params) as Promise<{
      data: LoginHistoryItem[];
      meta: PaginationMeta;
    }>,
  accountActivity: () =>
    api.get<{ createdAt: string; lastLoginAt: string | null; passwordChangedAt: string | null }>(
      '/profile/account-activity',
    ),
};
