import { useQuery } from '@tanstack/react-query';
import { APP_VERSION, UNDER_DEVELOPMENT } from '@akshar/shared';
import { PageHeader } from '../../components/common/page-header';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { useAuth } from '../../hooks/use-auth';
import { settingsService } from '../../services/settings.service';
import { AiAccessCard } from './ai-access-card';
import { CompanyCard } from './company-card';
import { DayEndCard } from './day-end-card';

/**
 * The company's own details, then read-only system information. Those values come from the running API
 * configuration, so this page never shows stale or invented numbers.
 */
export function SettingsPage() {
  const { can } = useAuth();
  const info = useQuery({
    queryKey: ['settings', 'system'],
    queryFn: async () => (await settingsService.system()).data,
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" description="Company details, system information and the security policy." />
      <CompanyCard />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DayEndCard />
        {can('settings.edit') ? <AiAccessCard /> : null}
      </div>
      {info.isPending ? (
        <LoadingSkeleton rows={4} />
      ) : info.isError ? (
        <ErrorState message={info.error.message} onRetry={() => info.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Application</CardTitle>
              <CardDescription>Where this panel is running</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted-foreground">Environment</dt>
                <dd className="font-medium text-foreground capitalize">{info.data?.environment}</dd>
                <dt className="text-muted-foreground">Version</dt>
                <dd className="font-medium text-foreground">
                  {APP_VERSION}
                  {UNDER_DEVELOPMENT ? ' (under development)' : ''}
                </dd>
                <dt className="text-muted-foreground">API version</dt>
                <dd className="font-medium text-foreground">{info.data?.apiVersion}</dd>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Security policy</CardTitle>
              <CardDescription>Enforced by the API on every request</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted-foreground">Access token lifetime</dt>
                <dd className="font-medium text-foreground">{info.data?.security.accessTokenTtl}</dd>
                <dt className="text-muted-foreground">Session lifetime (idle)</dt>
                <dd className="font-medium text-foreground">{info.data?.security.refreshTokenTtlDays} days</dd>
                <dt className="text-muted-foreground">Lockout after</dt>
                <dd className="font-medium text-foreground">
                  {info.data?.security.maxFailedLoginAttempts} failed attempts
                </dd>
                <dt className="text-muted-foreground">Lockout duration</dt>
                <dd className="font-medium text-foreground">{info.data?.security.lockoutMinutes} minutes</dd>
                <dt className="text-muted-foreground">Minimum password length</dt>
                <dd className="font-medium text-foreground">{info.data?.security.passwordMinLength} characters</dd>
              </dl>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
