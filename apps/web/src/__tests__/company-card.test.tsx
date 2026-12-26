import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '../contexts/auth-context';
import { CompanyCard } from '../features/settings/company-card';
import { settingsService } from '../services/settings.service';

const COMPANY = { name: 'Sample Valves', stateCode: '27', gstin: null, phone: '98', logoUrl: null, address: 'Plot 1' };

function show(permissions: string[]) {
  const auth = {
    admin: { company: COMPANY },
    can: (p: string) => permissions.includes(p),
  } as unknown as AuthContextValue;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth}>
        <CompanyCard />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

it('shows the details without controls to those who may only look', () => {
  show(['settings.view']);
  expect(screen.getByText('27 · Maharashtra')).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('Upload logo')).toBeNull();
});

it('saves changed details and refuses a logo of the wrong kind', async () => {
  const save = vi.spyOn(settingsService, 'updateCompany').mockResolvedValue({} as never);
  const upload = vi.spyOn(settingsService, 'uploadLogo').mockResolvedValue({} as never);
  show(['settings.edit']);
  const input = screen.getByLabelText('Upload logo');
  await userEvent.setup({ applyAccept: false }).upload(input, new File(['x'], 'l.svg', { type: 'image/svg+xml' }));
  expect(screen.getByRole('alert')).toHaveTextContent('PNG, JPEG or WebP');
  expect(upload).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  await userEvent.type(await screen.findByLabelText('Phone'), '765');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ phone: '98765', gstin: null })));
});
