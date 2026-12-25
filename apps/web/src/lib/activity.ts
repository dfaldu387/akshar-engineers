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
  'planning.limits_updated': 'Changed stage time limits',
  'work_order.created': 'Raised work order',
  'work_order.updated': 'Edited details',
  'work_order.cancelled': 'Cancelled work order',
  'work_order.stage_start': 'Started',
  'work_order.stage_complete': 'Completed',
  'work_order.stage_hold': 'Held',
  'work_order.stage_resume': 'Resumed',
  'work_order.stage_reopen': 'Reopened',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, ' ');
}

/** Adds the stage and work order an entry refers to, e.g. "Completed Turning-1 · S-1269". */
export function activitySummary(
  action: string,
  metadata: Record<string, unknown> | null,
  withWorkOrder = true,
): string {
  const part = (key: string) => (typeof metadata?.[key] === 'string' ? (metadata[key] as string) : '');
  const label = [actionLabel(action), part('stage')].filter(Boolean).join(' ');
  return withWorkOrder && part('woNo') ? `${label} · ${part('woNo')}` : label;
}
