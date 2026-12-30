import type {
  ApiToken,
  ApiTokenInput,
  DayEndSettings,
  DayEndSettingsInput,
  CompanyDetailsInput,
  CompanyProfile,
  SubscriptionOverview,
  SystemInfo,
} from '@akshar/shared';
import { api } from '../lib/api';

export const settingsService = {
  system: () => api.get<SystemInfo>('/settings/system'),
  subscription: async () => (await api.get<SubscriptionOverview>('/settings/subscription')).data,
  dayEnd: async () => (await api.get<DayEndSettings>('/settings/day-end')).data,
  saveDayEnd: async (input: DayEndSettingsInput) => (await api.put<DayEndSettings>('/settings/day-end', input)).data,
  sendDayEnd: async () => (await api.post<{ channelId: string }>('/settings/day-end/send')).data,
  accessKeys: async () => (await api.get<ApiToken[]>('/settings/ai-access')).data,
  createAccessKey: async (input: ApiTokenInput) =>
    (await api.post<{ token: string }>('/settings/ai-access', input)).data.token,
  removeAccessKey: (id: string) => api.delete(`/settings/ai-access/${id}`),
  updateCompany: (input: CompanyDetailsInput) => api.put<CompanyProfile>('/settings/company', input),
  uploadLogo: (file: File) => {
    const form = new FormData();
    form.append('logo', file);
    return api.upload<CompanyProfile>('/settings/company/logo', form);
  },
  removeLogo: () => api.delete<CompanyProfile>('/settings/company/logo'),
};
