import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput, type MasterAdmin } from '@akshar/shared';
import { FormField } from '../../components/common/form-field';
import { PasswordInput } from '../../components/common/password-input';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { masterService } from '../../services/master.service';

export function MasterLogin({ onSignedIn }: { onSignedIn: (admin: MasterAdmin) => void }) {
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      onSignedIn(await masterService.login(values));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    }
  });
  return (
    <main className="flex min-h-[calc(100dvh-var(--notice-height))] items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-2xl font-semibold">Master Admin</h1>
        <p className="mt-1 text-sm text-muted-foreground">Companies, plans and subscriptions.</p>
        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}
          <FormField label="Email address" required error={formState.errors.email?.message}>
            <Input type="email" autoComplete="username" autoFocus {...register('email')} />
          </FormField>
          <FormField label="Password" required error={formState.errors.password?.message}>
            <PasswordInput {...register('password')} />
          </FormField>
          <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>
            Sign in
          </Button>
        </form>
      </Card>
    </main>
  );
}
