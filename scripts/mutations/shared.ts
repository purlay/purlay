export const MESSAGES_TESTS = ['apps/api/src/features/chat/messages/messages.integration.test.ts'];

export const ANNOUNCEMENT_TESTS = 'apps/api/src/ingress/http/announcement.integration.test.ts';

export const SEARCH_TESTS = ['apps/api/src/features/chat/search/search.integration.test.ts'];

export const SOCKET_TESTS = ['apps/api/src/realtime/sockets.integration.test.ts'];

export const SESSIONS_TESTS = 'apps/api/src/modules/auth/sessions.integration.test.ts';

export const AUTH_TESTS = 'apps/api/src/ingress/http/auth.integration.test.ts';

export const BOOT_TESTS = 'apps/api/src/platform/migrate-on-start.integration.test.ts';

export const RUNTIME_UNIT_TESTS = 'apps/api/src/modules/setup/runtime.test.ts';

export const SWAP_TESTS = 'apps/api/src/ingress/http/settings-swap.integration.test.ts';

export const LIFECYCLE_TESTS = 'apps/api/src/lifecycle.test.ts';

export const SERVER_TESTS = 'apps/api/src/ingress/http/server.integration.test.ts';

/**
 * Every part of the split cross-tenant suite (`testing/cross-tenant-suite.ts`). Built from the count, not read from
 * disk: the list is also loaded from a commit's `scripts/` alone (`mutation-selection.ts`), where no `apps/` exists.
 * `mutations.test.ts` holds the count to the files.
 */
const CROSS_TENANT_PARTS = 16;

/**
 * One part of the suite, for an entry that one or two parts catch: all sixteen run past the mutation runner's limit
 * for one entry (#1838). The suite deals its cases out round-robin, so a case added before the one an entry needs
 * moves that case to another part; the entry then survives the weekly run, and is pointed at the part found again by
 * running a copy of it against each one.
 */
export const crossTenantPart = (part: number): string =>
  `apps/api/src/ingress/http/cross-tenant-${String(part)}.integration.test.ts`;

export const CROSS_TENANT_TESTS: readonly string[] = Array.from(
  { length: CROSS_TENANT_PARTS },
  (_, index) => crossTenantPart(index + 1),
);

export const OIDC_TESTS = 'apps/api/src/ingress/http/oidc-sign-in.integration.test.ts';

export const GOOGLE_SIGN_IN_TESTS = 'apps/api/src/ingress/http/google-sign-in.integration.test.ts';

export const RESET_TESTS = 'apps/api/src/cli/admin-reset-password.integration.test.ts';

export const SETUP_UNIT_TESTS = 'apps/api/src/modules/setup/setup.test.ts';

export const SETUP_HTTP_TESTS = 'apps/api/src/ingress/http/setup.integration.test.ts';

export const PERSONAL_EXPORT_TESTS = 'apps/api/src/modules/export/personal.integration.test.ts';

export const PERSONAL_HTTP_TESTS = 'apps/api/src/ingress/http/personal-exports.integration.test.ts';

export const INVITE_MAIL_TESTS =
  'apps/api/src/modules/workspaces/invitation-mail.integration.test.ts';
