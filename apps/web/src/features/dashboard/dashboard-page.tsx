import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {
  Activity,
  ChevronRight,
  KeyRound,
  LogIn,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ActivityItem, LoginHistoryItem } from '@akshar/shared';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { StatCard } from '../../components/common/stat-card';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../hooks/use-auth';
import { formatDateTime, formatRelative } from '../../lib/format';
import { TONE_CLASSES, TONE_HEX, type Tone } from '../../lib/tones';
import { useTheme } from '../../contexts/theme-context';
import { cn } from '../../lib/utils';
import { dashboardService, type DashboardRange } from '../../services/dashboard.service';

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.password_reset': 'Reset password',
  'auth.password_reset_requested': 'Requested password reset',
  'profile.updated': 'Updated profile',
  'profile.password_changed': 'Changed password',
  'profile.avatar_updated': 'Updated profile picture',
  'profile.avatar_removed': 'Removed profile picture',
  'session.revoked': 'Revoked a session',
  'session.revoked_others': 'Signed out other sessions',
  'user.created': 'Created a user',
  'user.updated': 'Updated a user',
  'user.deleted': 'Deleted a user',
  'role.created': 'Created a role',
  'role.updated': 'Updated a role',
  'role.deleted': 'Deleted a role',
  'role.permissions_updated': 'Changed role permissions',
  'admin.super_admin_bootstrapped': 'Super Admin bootstrapped',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, ' ');
}

const RANGE_OPTIONS = [
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'Last 90 days', value: '90d' },
];

function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

interface QuickAction {
  title: string;
  description: string;
  to: string;
  icon: LucideIcon;
  tone: Tone;
  permission: string;
}

const QUICK_ACTIONS: QuickAction[] = [
  { title: 'Add Administrator', description: 'Invite a new admin and assign roles', to: '/users?new=1', icon: UserPlus, tone: 'blue', permission: 'users.create' },
  { title: 'Create Role', description: 'Group permissions into a reusable role', to: '/roles?new=1', icon: ShieldCheck, tone: 'teal', permission: 'roles.create' },
  { title: 'Manage Permissions', description: 'Review and assign role permissions', to: '/roles', icon: KeyRound, tone: 'purple', permission: 'roles.view' },
  { title: 'View Activity Logs', description: 'See recent sensitive changes', to: '/profile?tab=history', icon: Activity, tone: 'orange', permission: 'profile.view' },
];

export function DashboardPage() {
  const { resolved } = useTheme();
  const chart = chartPalette(resolved === 'dark');
  const [range, setRange] = useState<DashboardRange>('30d');
  const summary = useQuery({
    queryKey: ['dashboard', 'summary', range],
    queryFn: async () => (await dashboardService.summary(range)).data,
  });
  const activity = useQuery({
    queryKey: ['dashboard', 'activity', range],
    queryFn: () => dashboardService.activity(range, 1, 6),
  });
  const logins = useQuery({
    queryKey: ['dashboard', 'login-history', range],
    queryFn: () => dashboardService.loginHistory(range, 1, 6),
  });
  const { admin, can } = useAuth();

  const s = summary.data;
  const loading = summary.isPending;
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const firstName = admin?.fullName.split(' ')[0];
  const quickActions = QUICK_ACTIONS.filter((a) => can(a.permission));

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 rounded-3xl bg-brand-gradient p-6 text-white shadow-lift sm:p-8 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-medium ring-1 ring-white/25">
            {today}
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
            {greeting(new Date())}
            {firstName ? `, ${firstName}` : ''}!
          </h1>
          <p className="mt-1.5 text-sm text-white/85">Here&apos;s what&apos;s happening across your organization.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <FilterDropdown
            label="Date range"
            value={range}
            onChange={(v) => setRange(v as DashboardRange)}
            options={RANGE_OPTIONS}
          />
          <PermissionGuard allOf={['users.create']}>
            <Button asChild variant="secondary" className="bg-white text-[#3B2A8F] hover:bg-white/90">
              <Link to="/users?new=1">
                <UserPlus aria-hidden="true" /> Add administrator
              </Link>
            </Button>
          </PermissionGuard>
        </div>
      </section>

      {summary.isError ? (
        <ErrorState message={summary.error.message} onRetry={() => summary.refetch()} />
      ) : (
        <section aria-labelledby="stats-heading">
          <h2 id="stats-heading" className="sr-only">
            Key statistics
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total administrators" value={s?.totals.adminUsers} icon={Users} tone="purple" loading={loading} />
            <StatCard
              label="Active administrators"
              value={s?.totals.activeUsers}
              icon={UserCheck}
              tone="teal"
              loading={loading}
              hint={s ? `${formatNumberSafe(s.totals.inactiveUsers)} inactive` : undefined}
            />
            <StatCard label="Total roles" value={s?.totals.roles} icon={ShieldCheck} tone="blue" loading={loading} />
            <StatCard label="Total permissions" value={s?.totals.permissions} icon={KeyRound} tone="orange" loading={loading} />
          </div>
        </section>
      )}

      {quickActions.length > 0 ? (
        <section aria-labelledby="quick-heading" className="space-y-3">
          <h2 id="quick-heading" className="text-lg font-semibold tracking-tight text-foreground">
            Quick actions
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {quickActions.map((a) => (
              <QuickActionCard key={a.title} action={a} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid min-w-0 gap-6 xl:grid-cols-3">
        <Card className="min-w-0 rounded-2xl xl:col-span-2">
          <CardHeader>
            <CardTitle>Role distribution</CardTitle>
            <CardDescription>Active admins per role, from the database</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <LoadingSkeleton rows={4} />
            ) : s && s.roleDistribution.length > 0 ? (
              <div className="h-64 w-full" data-testid="role-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={s.roleDistribution} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <defs>
                      <linearGradient id="roleBar" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#6C4CE6" />
                        <stop offset="100%" stopColor="#3478F6" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid horizontal={false} stroke={chart.grid} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: chart.tick }} stroke={chart.axis} />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12, fill: chart.label }} stroke={chart.axis} />
                    <ChartTooltip cursor={{ fill: chart.cursor }} contentStyle={chart.tooltip} />
                    <Bar dataKey="count" name="Admins" radius={[0, 8, 8, 0]} fill="url(#roleBar)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState title="No roles yet" description="Create a role to see how admins are distributed." />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 rounded-2xl">
          <CardHeader>
            <CardTitle>User status</CardTitle>
            <CardDescription>Share of active and inactive admins</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <LoadingSkeleton rows={3} />
            ) : s && s.totals.adminUsers > 0 ? (
              <div className="h-64 w-full" data-testid="status-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={s.statusOverview} dataKey="count" nameKey="status" innerRadius={55} outerRadius={85} paddingAngle={3} stroke="none">
                      {s.statusOverview.map((entry) => (
                        <Cell key={entry.status} fill={entry.status === 'active' ? TONE_HEX.teal : chart.inactive} />
                      ))}
                    </Pie>
                    <Legend verticalAlign="bottom" formatter={(v) => (v === 'active' ? 'Active' : 'Inactive')} />
                    <ChartTooltip contentStyle={chart.tooltip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState title="No admins yet" />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid min-w-0 gap-6">
        <Card className="min-w-0 rounded-2xl">
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Recent system activity</CardTitle>
              <CardDescription>Sensitive changes across the panel</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/profile?tab=history">
                View all <ChevronRight aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {activity.isError ? (
              <ErrorState message={activity.error.message} onRetry={() => activity.refetch()} />
            ) : (
              <DataTable<ActivityItem>
                caption="Recent admin activity"
                rows={activity.data?.data ?? []}
                isLoading={activity.isPending}
                rowKey={(r) => r.id}
                columns={
                  [
                    { key: 'what', header: 'Activity', cell: (r) => <span className="font-medium">{actionLabel(r.action)}</span> },
                    { key: 'who', header: 'By', cell: (r) => r.actorName ?? 'System', className: 'text-muted-foreground' },
                    {
                      key: 'when',
                      header: 'When',
                      cell: (r) => <span title={formatDateTime(r.createdAt)}>{formatRelative(r.createdAt)}</span>,
                      className: 'whitespace-nowrap text-muted-foreground',
                    },
                  ] satisfies Column<ActivityItem>[]
                }
                emptyState={<EmptyState icon={Activity} title="No activity in this range" />}
              />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 rounded-2xl">
          <CardHeader>
            <CardTitle>Recent login activity</CardTitle>
            <CardDescription>Successful and failed sign-in attempts</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {logins.isError ? (
              <ErrorState message={logins.error.message} onRetry={() => logins.refetch()} />
            ) : (
              <DataTable<LoginHistoryItem>
                caption="Recent login history"
                rows={logins.data?.data ?? []}
                isLoading={logins.isPending}
                rowKey={(r) => r.id}
                columns={
                  [
                    { key: 'email', header: 'Account', cell: (r) => r.email },
                    {
                      key: 'outcome',
                      header: 'Outcome',
                      cell: (r) =>
                        r.success ? (
                          <Badge tone="success">
                            <LogIn className="size-3" aria-hidden="true" /> Signed in
                          </Badge>
                        ) : (
                          <Badge tone="danger" title={r.failureReason ?? undefined}>
                            Failed
                          </Badge>
                        ),
                    },
                    { key: 'ip', header: 'IP address', cell: (r) => r.ipAddress ?? '—', hideBelow: 'md', className: 'text-muted-foreground' },
                    { key: 'when', header: 'When', cell: (r) => formatRelative(r.createdAt), className: 'whitespace-nowrap text-muted-foreground' },
                  ] satisfies Column<LoginHistoryItem>[]
                }
                emptyState={<EmptyState title="No sign-in attempts in this range" />}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function QuickActionCard({ action }: { action: QuickAction }) {
  const Icon = action.icon;
  const t = TONE_CLASSES[action.tone];
  return (
    <Link
      to={action.to}
      className="group flex min-h-[112px] flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-transparent hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <span className={cn('flex size-11 items-center justify-center rounded-xl shadow-sm', t.solid)} aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </div>
      <div className="mt-4">
        <p className="font-semibold text-foreground">{action.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{action.description}</p>
      </div>
    </Link>
  );
}

/** Chart colours for light and dark surfaces. Recharts needs raw colours, so these cannot be CSS variables. */
function chartPalette(dark: boolean) {
  return dark
    ? {
        grid: '#2E2A4A', axis: '#3A3556', tick: '#A9A3CC', label: '#D6D2F0', cursor: '#241F3D', inactive: '#4A4566',
        tooltip: { borderRadius: 12, border: '1px solid #3A3556', background: '#1B1733', color: '#EDEBFA', boxShadow: '0 12px 32px -12px rgb(0 0 0 / 0.6)', fontSize: 12 },
      }
    : {
        grid: '#ECEAF8', axis: '#D9D5EE', tick: '#7C78A0', label: '#4B4670', cursor: '#F4F2FD', inactive: '#CFCBE6',
        tooltip: { borderRadius: 12, border: '1px solid #E4E0F5', boxShadow: '0 12px 32px -12px rgb(36 19 77 / 0.25)', fontSize: 12 },
      };
}

function formatNumberSafe(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}

