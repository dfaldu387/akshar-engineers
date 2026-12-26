import type {
  BillingContact,
  BillingContactInput,
  ChangePasswordInput,
  CompanyAccessInput,
  CompanyCreateInput,
  CompanyDetail,
  CompanyListItem,
  CompanyOwner,
  CompanyOwnerInput,
  CompanyUpdateInput,
  InvoiceSettings,
  InvoiceSettingsInput,
  LoginInput,
  MasterAdmin,
  PaymentInput,
  Plan,
  PlanInput,
  SubscriptionChangeInput,
} from '@akshar/shared';
import { api } from '../lib/api';

const at = (id: string) => `/master/companies/${id}`;

export const masterService = {
  me: async () => (await api.get<MasterAdmin>('/master/me')).data,
  login: async (input: LoginInput) => (await api.post<MasterAdmin>('/master/login', input)).data,
  logout: () => api.post<unknown>('/master/logout'),
  changePassword: (input: ChangePasswordInput) => api.post<unknown>('/master/password', input),

  companies: async () => (await api.get<CompanyListItem[]>('/master/companies')).data,
  company: async (id: string) => (await api.get<CompanyDetail>(at(id))).data,
  createCompany: async (input: CompanyCreateInput) => (await api.post<CompanyDetail>('/master/companies', input)).data,
  updateCompany: (id: string, input: CompanyUpdateInput) => api.put<CompanyDetail>(at(id), input),
  setAccess: (id: string, input: CompanyAccessInput) => api.post<CompanyDetail>(`${at(id)}/access`, input),

  addPayment: (id: string, input: PaymentInput) => api.post<CompanyDetail>(`${at(id)}/payments`, input),
  changeSubscription: (id: string, input: SubscriptionChangeInput) =>
    api.post<CompanyDetail>(`${at(id)}/subscription`, input),
  cancelRecord: (id: string, recordId: string, input: { reason: string }) =>
    api.post<CompanyDetail>(`${at(id)}/records/${recordId}/cancel`, input),

  createInvoice: (id: string, recordId: string) => api.post<CompanyDetail>(`${at(id)}/records/${recordId}/invoice`),

  addOwner: (id: string, input: CompanyOwnerInput) => api.post<CompanyDetail>(`${at(id)}/owners`, input),
  setOwnerStatus: (id: string, ownerId: string, status: CompanyOwner['status']) =>
    api.post<CompanyDetail>(`${at(id)}/owners/${ownerId}/status`, { status }),
  setOwnerPassword: (id: string, ownerId: string, input: { password: string }) =>
    api.post<CompanyDetail>(`${at(id)}/owners/${ownerId}/password`, input),

  plans: async () => (await api.get<Plan[]>('/master/plans')).data,
  savePlan: (id: string | null, input: PlanInput) =>
    id ? api.put<Plan>(`/master/plans/${id}`, input) : api.post<Plan>('/master/plans', input),

  billingContact: async () => (await api.get<BillingContact>('/master/billing-contact')).data,
  invoiceSettings: async () => (await api.get<InvoiceSettings>('/master/invoice-settings')).data,
  saveInvoiceSettings: (input: InvoiceSettingsInput) => api.put<InvoiceSettings>('/master/invoice-settings', input),
  saveBillingContact: (input: BillingContactInput) => api.put<BillingContact>('/master/billing-contact', input),
};
