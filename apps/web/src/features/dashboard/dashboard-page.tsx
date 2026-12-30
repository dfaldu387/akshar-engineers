import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import { PageHeader } from '../../components/common/page-header';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../hooks/use-auth';
import { activitySummary } from '../../lib/activity';
import { formatDateTime, formatRelative, shopFormat } from '../../lib/format';
import { TONE_CLASSES, TONE_HEX, type Tone } from '../../lib/tones';
import { KpiBoard } from './kpi-board';
import { useTheme } from '../../contexts/theme-context';
import { cn } from '../../lib/utils';
import { dashboardService, type DashboardRange } from '../../services/dashboard.service';

const RANGE_OPTIONS = [
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'Last 90 days', value: '90d' },
];

interface QuickAction {
  title: string;
  description: string;
  to: string;
  icon: LucideIcon;
  tone: Tone;
  permission: string;
}

const QUICK_ACTIONS: QuickAction[] = [
  {
    title: 'Add Administrator',
    description: 'Invite a new admin and assign roles',
    to: '/users?new=1',
    icon: UserPlus,
    tone: 'blue',
    permission: 'users.create',
  },
  {
    title: 'Create Role',
    description: 'Group permissions into a reusable role',
    to: '/roles?new=1',
    icon: ShieldCheck,
    tone: 'teal',
    permission: 'roles.create',
  },
  {
    title: 'Manage Permissions',
    description: 'Review and assign role permissions',
    to: '/roles',
    icon: KeyRound,
    tone: 'brand',
    permission: 'roles.view',
  },
  {
    title: 'View Activity Logs',
    description: 'See recent sensitive changes',
    to: '/profile?tab=history',
    icon: Activity,
    tone: 'orange',
    permission: 'profile.view',
  },
];

const todayFormat = shopFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TABS = { business: 'Business', administration: 'Administration' } as const;

export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'administration' ? 'administration' : 'business';
  const today = todayFormat.format(new Date());
  return (
    <div className="space-y-4">
      <PageHeader title="Dashboard" description={today} />
      <div role="tablist" aria-label="Dashboard" className="flex gap-1 border-b border-border">
        {Object.entries(TABS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === tab}
            onClick={() => setParams(id === 'business' ? {} : { tab: id }, { replace: true })}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              id === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TABS[tab]}>
        {tab === 'business' ? <KpiBoard /> : <Administration />}
      </div>
    </div>
  );
}

/** People, roles and sign-ins. */
function Administration() {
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
  const { can } = useAuth();

  const s = summary.data;
  const loading = summary.isPending;
  const quickActions = QUICK_ACTIONS.filter((a) => can(a.permission));

  return (
    <div className="space-y-4">
      <FilterDropdown
        label="Date range"
        value={range}
        onChange={(v) => setRange(v as DashboardRange)}
        options={RANGE_OPTIONS}
      />

      {summary.isError ? (
        <ErrorState message={summary.error.message} onRetry={() => summary.refetch()} />
      ) : (
        <section aria-labelledby="stats-heading">
          <h2 id="stats-heading" className="mb-2 text-base font-semibold text-foreground">
            Administration
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total administrators"
              value={s?.totals.adminUsers}
              icon={Users}
              tone="brand"
              loading={loading}
            />
            <StatCard
              label="Active administrators"
              value={s?.totals.activeUsers}
              icon={UserCheck}
              tone="teal"
              loading={loading}
              hint={s ? `${formatNumberSafe(s.totals.inactiveUsers)} inactive` : undefined}
            />
            <StatCard label="Total roles" value={s?.totals.roles} icon={ShieldCheck} tone="blue" loading={loading} />
            <StatCard
              label="Total permissions"
              value={s?.totals.permissions}
              icon={KeyRound}
              tone="orange"
              loading={loading}
            />
          </div>
        </section>
      )}

      {quickActions.length > 0 ? (
        <section aria-labelledby="quick-heading" className="space-y-2">
          <h2 id="quick-heading" className="text-base font-semibold text-foreground">
            Quick actions
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {quickActions.map((a) => (
              <QuickActionCard key={a.title} action={a} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        <Card className="min-w-0 rounded-2xl xl:col-span-2">
          <CardHeader>
            <CardTitle>Role distribution</CardTitle>
            <CardDescription>Active admins per role, from the database</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <LoadingSkeleton rows={4} />
            ) : s && s.roleDistribution.length > 0 ? (
              <div className="h-52 w-full" data-testid="role-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={s.roleDistribution} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} stroke={chart.grid} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: chart.tick }}
                      stroke={chart.axis}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={110}
                      tick={{ fontSize: 12, fill: chart.label }}
                      stroke={chart.axis}
                    />
                    <ChartTooltip cursor={{ fill: chart.cursor }} contentStyle={chart.tooltip} />
                    <Bar dataKey="count" name="Admins" radius={[0, 2, 2, 0]} barSize={18} fill={chart.bar} />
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
              <div className="h-52 w-full" data-testid="status-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={s.statusOverview}
                      dataKey="count"
                      nameKey="status"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={3}
                      stroke="none"
                    >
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

      <div className="grid min-w-0 gap-4">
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
                    {
                      key: 'what',
                      sort: (r) => activitySummary(r.action, r.metadata),
                      header: 'Activity',
                      cell: (r) => <span className="font-medium">{activitySummary(r.action, r.metadata)}</span>,
                    },
                    {
                      key: 'who',
                      sort: (r) => r.actorName,
                      header: 'By',
                      cell: (r) => r.actorName ?? 'System',
                      className: 'text-muted-foreground',
                    },
                    {
                      key: 'when',
                      sort: (r) => r.createdAt,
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
                    { key: 'email', sort: (r) => r.email, header: 'Account', cell: (r) => r.email },
                    {
                      key: 'outcome',
                      sort: (r) => (r.success ? 1 : 0),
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
                    {
                      key: 'ip',
                      sort: (r) => r.ipAddress,
                      header: 'IP address',
                      cell: (r) => r.ipAddress ?? '—',
                      hideBelow: 'md',
                      className: 'text-muted-foreground',
                    },
                    {
                      key: 'when',
                      sort: (r) => r.createdAt,
                      header: 'When',
                      cell: (r) => formatRelative(r.createdAt),
                      className: 'whitespace-nowrap text-muted-foreground',
                    },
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
      className="group flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 shadow-panel transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className={cn('size-4 shrink-0', t.text)} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{action.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{action.description}</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

/** Chart colours for light and dark surfaces. Recharts needs raw colours, so these cannot be CSS variables. */
function chartPalette(dark: boolean) {
  return dark
    ? {
        grid: '#263241',
        axis: '#354456',
        tick: '#9FB0C2',
        label: '#D3DDE8',
        cursor: '#1C2734',
        inactive: '#4B5B6D',
        bar: '#5BA6DE',
        tooltip: {
          borderRadius: 6,
          border: '1px solid #354456',
          background: '#17212C',
          color: '#E8EEF5',
          boxShadow: '0 12px 32px -12px rgb(0 0 0 / 0.6)',
          fontSize: 12,
        },
      }
    : {
        grid: '#E6EBF0',
        axis: '#CBD5DF',
        tick: '#66768A',
        label: '#37475A',
        cursor: '#F1F6FB',
        inactive: '#C3CDD8',
        bar: '#0058A0',
        tooltip: {
          borderRadius: 6,
          border: '1px solid #D5DDE6',
          boxShadow: '0 12px 32px -12px rgb(16 42 67 / 0.25)',
          fontSize: 12,
        },
      };
}

function formatNumberSafe(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}
