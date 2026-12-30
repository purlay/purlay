/**
 * The order of the API's core modules (`ARCHITECTURE.md` §4): a module imports only those before it, so each can be read, tested
 * and changed with what is below it alone. Types count as well: a file that names another module's type is not read without it.
 * Tests may import any module.
 */
import type { WebImport } from './web-imports';

/** From the lowest up. A new folder under `modules/` takes its place here before it is imported. */
export const CORE_MODULE_ORDER = [
  'auth',
  'audit',
  'attachments',
  'images',
  'quotas',
  'export',
  'find',
  'workspaces',
  'push',
  'inbox',
  'workers',
  'setup',
  'github',
  'jobs',
  'entitlements',
  'suspension',
  'users',
  'administration',
] as const;

/** The imports against the order that are left, as `from -> to`. It only shrinks: one that is gone is taken off. */
export const REVERSE_IMPORTS: readonly string[] = [
  'auth/better-auth.ts -> administration/admission.ts',
  'auth/better-auth.ts -> workspaces/channels-port.ts',
  'auth/better-auth.ts -> workspaces/directory/native-auth.ts',
  'auth/better-auth.ts -> workspaces/identity/catalogue.ts',
  'auth/better-auth.ts -> workspaces/identity/native-auth.ts',
  'auth/better-auth.ts -> workspaces/invitation-delivery.ts',
  'auth/better-auth.ts -> workspaces/invitation-passport.ts',
  'auth/better-auth.ts -> workspaces/invitations.ts',
  'auth/better-auth.ts -> workspaces/member-departures.ts',
  'auth/first-link.ts -> audit/server-audit.ts',
  'auth/first-password.ts -> audit/server-audit.ts',
  'auth/magic-link.ts -> workspaces/invitation-passport.ts',
  'auth/native-handoff.ts -> workspaces/identity/authority.ts',
  'auth/password-reset.ts -> audit/server-audit.ts',
  'auth/remove-identity.ts -> audit/server-audit.ts',
  'auth/sessions.ts -> administration/admission.ts',
  'entitlements/peers.ts -> suspension/apply.ts',
  'push/settings.ts -> administration/changes.ts',
  'push/settings.ts -> setup/setup.ts',
  'setup/authorized-change.ts -> administration/changes.ts',
  'setup/authorized-change.ts -> administration/recent-sign-in.ts',
  'setup/server-admin.ts -> administration/changes.ts',
  'setup/server-admin.ts -> administration/password-link-rules.ts',
  'setup/server-admin.ts -> administration/recent-sign-in.ts',
  'setup/wizard.ts -> administration/password-link-rules.ts',
  'suspension/apply.ts -> administration/changes.ts',
  'users/erasure.ts -> administration/changes.ts',
  'users/erasure.ts -> administration/password-link-rules.ts',
  'users/suspension.ts -> administration/changes.ts',
  'workspaces/deep-work.ts -> users/quiet-hours.ts',
  'workspaces/deletion-purge.ts -> jobs/jobs.ts',
  'workspaces/deletion-purge.ts -> push/retire.ts',
  'workspaces/guest-conversion.ts -> users/profile.ts',
  'workspaces/members.ts -> users/profile.ts',
  'workspaces/retention.ts -> setup/setup.ts',
  'workspaces/workspaces.ts -> users/profile.ts',
];

const OUTSIDE = '../';
const TEST_CODE = /\.(test|testing)\.ts$/;

/** What is wrong with who imports whom among the core's modules, one sentence each. */
export const orderProblems = (
  imports: readonly WebImport[],
  order: readonly string[],
  reverse: readonly string[],
): string[] => {
  const problems = new Set<string>();
  const found = new Set<string>();
  for (const { from, to } of imports) {
    if (TEST_CODE.test(from) || to.startsWith(OUTSIDE)) continue;
    const [importer = '', imported = ''] = [from, to].map((path) => path.split('/')[0]);
    if (importer === imported) continue;
    const unplaced = [importer, imported].filter((module) => !order.includes(module));
    for (const module of unplaced) problems.add(`${module} has no place in CORE_MODULE_ORDER`);
    if (unplaced.length > 0 || order.indexOf(imported) < order.indexOf(importer)) continue;
    const key = `${from} -> ${to}`;
    found.add(key);
    if (!reverse.includes(key))
      problems.add(`${key}: ${importer} is below ${imported} and may not import it`);
  }
  for (const key of reverse)
    if (!found.has(key)) problems.add(`${key} is no longer an import; take it off REVERSE_IMPORTS`);
  return [...problems];
};
