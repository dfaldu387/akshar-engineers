import type { CompanyDetailsInput, CompanyProfile, SubscriptionOverview, SystemInfo } from '@akshar/shared';
import { api } from '../lib/api';

export const settingsService = {
  system: () => api.get<SystemInfo>('/settings/system'),
  subscription: async () => (await api.get<SubscriptionOverview>('/settings/subscription')).data,
  updateCompany: (input: CompanyDetailsInput) => api.put<CompanyProfile>('/settings/company', input),
  uploadLogo: (file: File) => {
    const form = new FormData();
    form.append('logo', file);
    return api.upload<CompanyProfile>('/settings/company/logo', form);
  },
  removeLogo: () => api.delete<CompanyProfile>('/settings/company/logo'),
};
