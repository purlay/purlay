// Area api-modules-github: ids ascending; areas.ts says what belongs here.
import type { Mutation } from '../mutate';

const GITHUB_APP = 'apps/api/src/modules/github/app.ts';

const GITHUB_ACCESS = 'apps/api/src/modules/github/access.ts';

const GITHUB_ERASURE = 'apps/api/src/modules/github/erasure.ts';

const GITHUB_CONNECTION_EVENTS = 'apps/api/src/modules/github/connection-events.ts';

const GITHUB_ISSUE_OPERATIONS = 'apps/api/src/modules/github/issue-operations.ts';

const GITHUB_APP_TESTS = 'apps/api/src/features/chat/http/github-app.integration.test.ts';

const GITHUB_ISSUES_TESTS = 'apps/api/src/features/chat/http/github-issues.integration.test.ts';

const GITHUB_ERASURE_TESTS = 'apps/api/src/ingress/http/github-erasure.integration.test.ts';

export const API_MODULES_GITHUB: readonly Mutation[] = [
  {
    id: 'erasure-hook-asks-no-revocation',
    why: 'the erasure deletes an erased person’s sealed GitHub App tokens without handing back the revocation of the one it just took, so GitHub is never asked (#993)',
    file: GITHUB_ERASURE,
    find: '    afterCommit(async (services) => {\n      await revokeErasedAuthorization(services, authorization);\n    });\n',
    replace: '',
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'erasure-hook-clears-an-organisations-login',
    why: 'an erased person who connected the App on an organisation takes the organisation’s login out of the workspace’s installation with them (#997)',
    file: GITHUB_ERASURE,
    find: "    .where('account_type', '=', 'User')\n",
    replace: '',
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'erasure-hook-clears-anothers-login',
    why: 'erasing one person replaces the login of every personal-account installation, not only theirs (#997)',
    file: GITHUB_ERASURE,
    find: "    .where('connected_by', '=', userId)\n    .where('account_type', '=', 'User')\n",
    replace: "    .where('account_type', '=', 'User')\n",
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'erasure-hook-leaves-the-personal-login',
    why: 'the GitHub login of a personal account the erased person installed the App on stays in the installation (#997)',
    file: GITHUB_ERASURE,
    find: "    .where('connected_by', '=', userId)\n    .where('account_type', '=', 'User')\n",
    replace:
      "    .where('connected_by', '=', userId)\n    .where('account_type', '=', 'User')\n    .where('id', 'is', null)\n",
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'erasure-keeps-github-authorizations',
    why: 'an erased person’s sealed GitHub App tokens and GitHub login outlive them, since erasure keeps the users row and the key’s cascade never fires (D-246)',
    file: GITHUB_ERASURE,
    find: "    .deleteFrom('github_user_authorizations')\n    .where('user_id', '=', userId)\n",
    replace:
      "    .deleteFrom('github_user_authorizations')\n    .where('user_id', '=', userId)\n    .where('id', '=', '00000000-0000-4000-8000-000000000000')\n",
    tests: ['apps/api/src/modules/users/erasure.integration.test.ts'],
  },
  {
    id: 'erasure-revoke-never-renews-an-expired-token',
    why: 'an erased person’s expired access token is refused by GitHub, and their grant stays on GitHub with its refresh token valid',
    file: GITHUB_APP,
    find: '  error instanceof GitHubUnauthorized || error instanceof GitHubRevocationRefused;\n',
    replace: '  error instanceof GitHubUnauthorized && error instanceof GitHubRevocationRefused;\n',
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'erasure-revoke-refreshes-after-an-outage',
    why: 'a GitHub that is down is asked twice, once to revoke and once to refresh, each waiting out its own deadline',
    file: GITHUB_APP,
    find: '      if (!isRefusedToken(refused)) throw refused;\n',
    replace: '',
    tests: [GITHUB_ERASURE_TESTS],
  },
  {
    id: 'github-app-callback-any-browser',
    why: 'a trip comes back in somebody else’s browser and connects an installation, or a token, of the person who left (D-246)',
    file: GITHUB_APP,
    find: "  if (userId !== trip.user_id) return 'not-yours';\n",
    replace: '',
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-app-installation-by-a-member',
    why: 'a member starts an installation of the workspace’s GitHub App (D-246)',
    file: GITHUB_APP,
    find: "  if (context.role !== 'owner') {\n",
    replace: '  if (false) {\n',
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-app-installation-not-vouched',
    why: 'the installation id in the query, which anybody can write, is believed without GitHub saying the person can reach it (D-246)',
    file: GITHUB_APP,
    find: '  if (!(await api.userInstallationIds(tokens.accessToken)).includes(installationId)) {\n',
    replace: '  if (false) {\n',
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-app-let-go-before-the-session-is-held',
    why: 'the App let go beside the erasure of the account is answered as a fault (D-139)',
    file: GITHUB_APP,
    find: '  mayConnect(context);\n  await atomicallyInAsCaller(database, clock, context, async (transaction) => {\n    const removed',
    replace:
      '  mayConnect(context);\n  await atomicallyOn(database)(async (transaction) => {\n    const removed',
    tests: ['apps/api/src/ingress/http/erasure-order.integration.test.ts'],
  },
  {
    id: 'github-app-let-go-by-who-no-longer-owns-it',
    why: 'the App is let go by somebody who stopped being an owner while the letting go waited (D-246)',
    file: GITHUB_APP,
    find: '  await atomicallyInAsCaller(database, clock, context, async (transaction) => {\n    const removed',
    replace:
      '  await atomicallyAsCaller(database, clock, async (transaction) => {\n    const removed',
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-app-removal-kept-in-another-workspace',
    why: 'an installation GitHub removed is let go in one workspace and kept in the others that connected it (D-246)',
    file: GITHUB_CONNECTION_EVENTS,
    find: "        .returning(['id', 'workspace_id', 'account_login'])\n        .execute();\n",
    replace:
      "        .returning(['id', 'workspace_id', 'account_login'])\n        .execute()\n        .then((rows) => rows.slice(0, 1));\n",
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-app-state-never-expires',
    why: 'a trip started yesterday still comes back and connects (D-246)',
    file: GITHUB_APP,
    find: "    .where('expires_at', '>', clock.now())\n",
    replace: '',
    tests: [GITHUB_APP_TESTS],
  },
  {
    id: 'github-issue-never-gives-up',
    why: 'GitHub’s reads never show an issue and the operation stays unknown for ever, so the person can neither retry nor stop waiting (D-246 §4)',
    file: GITHUB_ISSUE_OPERATIONS,
    find: 'const RECONCILE_GIVE_UP_MS = 15 * 60_000;\n',
    replace: 'const RECONCILE_GIVE_UP_MS = 15 * 60_000 * 1_000_000;\n',
    tests: [GITHUB_ISSUES_TESTS],
  },
  {
    id: 'github-issue-refused-token-kept',
    why: 'a token GitHub refuses is kept, and the person is asked to authorize again for ever (D-246 §2)',
    file: GITHUB_ACCESS,
    find: "    await dependencies.database\n      .deleteFrom('github_user_authorizations')\n      .where('user_id', '=', userId)\n      .execute();\n    return authorizationRequired();\n",
    replace: '    return authorizationRequired();\n',
    tests: [GITHUB_ISSUES_TESTS],
  },
  {
    id: 'github-issue-suspended-installation-written-to',
    why: 'an installation GitHub suspended is still written through (D-246 §1)',
    file: GITHUB_ACCESS,
    find: '  if (row.suspended_at !== null) throw notConnected();\n',
    replace: '',
    tests: [GITHUB_ISSUES_TESTS],
  },
];
