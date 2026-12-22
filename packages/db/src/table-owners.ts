/**
 * Who owns each table (D-250, `MODULES.md` §5): the core, or one module. A foreign key goes from a module to
 * the core and never the other way, nor between modules, so that a module's tables can be left inert without
 * the core's pointing at them. `table-ownership.integration.test.ts` holds this list to the database, and the
 * keys to the rule: it has no exceptions (the last, `attachments -> messages`, went with `chat/0005`).
 *
 * An owner is the core or the id of a migration set (`PRODUCT_MIGRATION_SETS`), so there is no list of module names to
 * keep beside the sets: a module whose tables are in the list has a set, and a set is a module of the build
 * (`composition.test.ts` holds the sets to the bundled modules). Every table of the schema must be in the list, or the
 * file does not compile.
 */
import type { PRODUCT_MIGRATION_SETS } from './migrator';
import type { DB } from './schema';
export type TableOwner = 'core' | (typeof PRODUCT_MIGRATION_SETS)[number]['id'];

export const TABLE_OWNERS = {
  // Identity, tenancy, and what the core keeps for every module.
  accounts: 'core',
  admin_email_verification: 'core',
  apns_subscriptions: 'core',
  attachments: 'core',
  audit_log: 'core',
  // The workspace's GitHub App installation, a person's own authorization of the App and the trips to GitHub between
  // them: workspace infrastructure any module acts through, as the App's settings are (D-461).
  github_app_handshakes: 'core',
  github_app_installations: 'core',
  github_user_authorizations: 'core',
  // The notices of any module for one person, written through the `NotificationSink` port (D-286).
  inbox_entries: 'core',
  invitation_passports: 'core',
  job_runs: 'core',
  native_authorizations: 'core',
  object_deletions: 'core',
  // The facts one module tells another, a row for each consumer (D-288): only `platform/outbox*.ts` names it.
  outbox: 'core',
  personal_exports: 'core',
  push_intents: 'core',
  push_deliveries: 'core',
  push_notice_budgets: 'core',
  push_subscriptions: 'core',
  rate_limits: 'core',
  server_audit_log: 'core',
  server_settings: 'core',
  server_operational_status: 'core',
  session_authentication_evidence: 'core',
  sessions: 'core',
  setup_state: 'core',
  // Modules the administrator stopped at run time, for every workspace (D-296).
  suspended_modules: 'core',
  two_factors: 'core',
  users: 'core',
  verifications: 'core',
  workspace_exports: 'core',
  workspace_access_policies: 'core',
  workspace_access_policy_tests: 'core',
  workspace_session_assurances: 'core',
  workspace_mfa_factors: 'core',
  workspace_mfa_challenges: 'core',
  workspace_mfa_recovery_codes: 'core',
  workspace_identity_domains: 'core',
  workspace_identity_connections: 'core',
  workspace_identity_bindings: 'core',
  workspace_identity_sessions: 'core',
  workspace_invitations: 'core',
  workspace_invitation_recipients: 'core',
  workspace_invitation_mail_attempts: 'core',
  workspace_members: 'core',
  workspace_admission_controls: 'core',
  workspace_access_sources: 'core',
  workspace_access_roles: 'core',
  workspace_access_groups: 'core',
  workspace_access_group_members: 'core',
  workspace_access_role_grants: 'core',
  workspace_member_capabilities: 'core',
  workspace_directories: 'core',
  workspace_directory_credentials: 'core',
  workspace_directory_identity_links: 'core',
  workspace_directory_native_initializations: 'core',
  workspace_directory_scim_bindings: 'core',
  workspace_directory_scim_tombstones: 'core',
  workspace_directory_scim_subjects: 'core',
  workspace_directory_scim_users: 'core',
  workspace_directory_scim_grants: 'core',
  workspace_directory_scim_groups: 'core',
  workspace_directory_scim_group_members: 'core',
  // Which modules one workspace may use: the operator's grant, not the workspace's (D-289).
  workspace_modules: 'core',
  // Which fact was delivered to which consumer, kept after the outbox's row is swept, where the operator turned it on (#1305).
  outbox_ledger: 'core',
  // How many facts the sweep gave up on at their expiry, by consumer and type: the counter the scheduler's process cannot keep (D-353).
  outbox_expired: 'core',
  // What the operator lets one workspace do beyond or short of the build's defaults: a limit's override (#1306).
  workspace_quotas: 'core',
  workspaces: 'core',

  // Chat: channels and what is said in them, and the integrations that post into them.
  channel_bookmarks: 'chat',
  // Why a person left or was taken out of a channel, for the refusal of their own `SUBSCRIBE` (D-264).
  channel_departures: 'chat',
  channel_members: 'chat',
  channel_access_controls: 'chat',
  channel_access_group_mappings: 'chat',
  channel_access_member_grants: 'chat',
  channel_access_role_grants: 'chat',
  channel_member_capabilities: 'chat',
  channels: 'chat',
  github_app_deliveries: 'chat',
  github_deliveries: 'chat',
  github_integrations: 'chat',
  github_links: 'chat',
  github_operations: 'chat',
  github_repo_feeds: 'chat',
  incident_responders: 'chat',
  incident_updates: 'chat',
  incidents: 'chat',
  incoming_webhooks: 'chat',
  outgoing_webhooks: 'chat',
  webhook_deliveries: 'chat',
  webhook_delivery_attempts: 'chat',
  link_previews: 'chat',
  mentions: 'chat',
  // Written only by messages (a mention, a reply) and pointing at channels and messages: chat's own inbox. A
  // generic core inbox waits for a second module that writes to it.
  notifications: 'chat',
  urgent_message_repeats: 'chat',
  message_versions: 'chat',
  // Which message a file was sent with: made in chat's own migration set, with keys to the core's `attachments` and
  // to chat's `messages`, so no key runs from the core to chat (`MODULES.md` §10, step 8).
  message_attachments: 'chat',
  message_shared_links: 'chat',
  message_shared_jobs: 'chat',
  // Messages that refer to another module's record, by an opaque reference (D-391, `chat/0023`).
  message_record_references: 'chat',
  shared_link_backfill: 'chat',
  messages: 'chat',
  // A person's own drafts, reminders and messages deleted for them alone (chat's set, 0002–0004).
  hidden_messages: 'chat',
  message_reminders: 'chat',
  scheduled_message_attachments: 'chat',
  scheduled_messages: 'chat',
  missed_mail_letters: 'chat',
  missed_mail_claims: 'chat',
  pinned_messages: 'chat',
  reactions: 'chat',
  saved_messages: 'chat',
  saved_searches: 'chat',
  thread_follows: 'chat',
  thread_reads: 'chat',
  channel_read_scopes: 'chat',
  channel_groups: 'chat',
  channel_group_channels: 'chat',
  channel_level_timers: 'chat',

  // Projects: a workspace's work items, every issue among them, and the projects they sit in with their types, statuses
  // and the workspace's templates (its own set, `migrations/projects/`, D-364).
  work_items: 'projects',
  projects: 'projects',
  project_types: 'projects',
  project_statuses: 'projects',
  project_templates: 'projects',
  // An item's comments and its followers (D-366, `projects/0009`).
  work_item_comments: 'projects',
  work_item_followers: 'projects',
  // What happened to a project, as it happened, and when recording began (D-375, `projects/0019`).
  project_events: 'projects',
  project_events_since: 'projects',
  // Saved views, and each person's default view on a project (D-377, `projects/0023`).
  project_saved_views: 'projects',
  project_view_prefs: 'projects',
  // Links between items, blocking or related (plan G2, `projects/0024`).
  work_item_links: 'projects',
  // References between items, from a description or a comment (D-391, `projects/0027`).
  work_item_references: 'projects',
  // A project's labels and the labels its items wear (D-439, `projects/0029`).
  project_labels: 'projects',
  work_item_labels: 'projects',
  // A project's own fields, their options and the values its items hold in them (D-457, `projects/0031`).
  project_fields: 'projects',
  project_field_options: 'projects',
  work_item_field_values: 'projects',
  work_item_field_choices: 'projects',
  // Each person's own My work sections (D-386, `projects/0026`).
  my_work_placements: 'projects',
  // Fikirler: ideas and bugs, their decisions, votes, notes, history and the work they became (`projects/0030`).
  idea_counters: 'projects',
  ideas: 'projects',
  idea_votes: 'projects',
  idea_followers: 'projects',
  idea_views: 'projects',
  idea_notes: 'projects',
  idea_events: 'projects',
  idea_work_items: 'projects',
} as const satisfies Readonly<Record<keyof DB, TableOwner>>;

/** The tables one owner has, as a union of their names: what a module's handle is made of (`module-db.ts`). */
export type TablesOf<Owner extends TableOwner> = {
  [Table in keyof typeof TABLE_OWNERS]: (typeof TABLE_OWNERS)[Table] extends Owner ? Table : never;
}[keyof typeof TABLE_OWNERS];

/**
 * The columns of a core table that a module's set may add, drop or change, as `table.column`: the expand and the
 * contract of a link that moves into a module (`MODULES.md` §10, step 8), and nothing else, because a module adds
 * its own tables and leaves the core's as they are. **This list may only shrink** once the link is done: the cells
 * test (`migration-cells.integration.test.ts`) fails for a change that is not here.
 */
export const CORE_COLUMNS_A_SET_CHANGES: readonly string[] = [
  'attachments.message_id',
  'attachments.channel_id',
];

/** A column of a core table that exists for one module (`MODULES.md` §5, D-275). */
export interface CoreColumnForAModule {
  /** The module the column is for: its own files may name it, and the core's only where `coreFiles` says. */
  readonly module: Exclude<TableOwner, 'core'>;
  readonly why: string;
  /**
   * The core's files that may name the column, as paths from `apps/api/src`: the route that sets it, the erasure that
   * clears it, the export that lists it. A file outside this list that names it fails `core-columns.test.ts`.
   */
  readonly coreFiles: readonly string[];
}

/**
 * The columns of core tables that only one module uses, as `table.column`: kept where they are, because moving them is a
 * migration with a risk and nobody feels the pain (D-275). **This list may only shrink**: a module adds no column to a
 * core table (the cells test and `core-columns.test.ts` refuse it), `core-columns.test.ts` fixes its length, and a column
 * that moves to a table of its module's own is deleted from here in the change that moves it. D-275 says when one must.
 */
export const CORE_COLUMNS_FOR_A_MODULE: Readonly<Record<string, CoreColumnForAModule>> = {
  'server_settings.github_app_client_id': {
    module: 'chat',
    why: 'the id of the GitHub App chat’s integration signs in as; the Administration page that keeps it is the core’s',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'server_settings.github_app_client_secret_encrypted': {
    module: 'chat',
    why: 'the GitHub App’s client secret, sealed; read by chat’s integration, kept by the core’s Administration page',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'server_settings.github_app_id': {
    module: 'chat',
    why: 'the number of the GitHub App chat’s integration is installed as',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'server_settings.github_app_private_key_encrypted': {
    module: 'chat',
    why: 'the GitHub App’s private key, sealed, with which chat’s integration asks for installation tokens',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'server_settings.github_app_slug': {
    module: 'chat',
    why: 'the GitHub App’s address on GitHub, which chat’s integration links people to',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'server_settings.github_app_webhook_secret_encrypted': {
    module: 'chat',
    why: 'the secret GitHub signs chat’s webhook deliveries with, sealed',
    coreFiles: ['modules/setup/settings.ts'],
  },
  'users.away_chosen': {
    module: 'chat',
    why: 'whether the person chose to show as away, which chat’s presence shows to the others',
    coreFiles: [
      'modules/users/away.ts',
      'modules/workspaces/workspaces.ts',
      'modules/export/core-export.ts',
      'modules/export/core-personal-export.ts',
    ],
  },
  'users.missed_mail_since': {
    module: 'chat',
    why: 'the instant from which chat’s missed-mail job counts what waited unread for the person, and the one write chat makes to a core row',
    coreFiles: [
      'modules/users/erasure.ts',
      'modules/export/core-export.ts',
      'modules/export/core-personal-export.ts',
    ],
  },
  'workspaces.retention_days': {
    module: 'chat',
    why: 'how many days of messages chat’s purge keeps, set from the core’s workspace settings',
    coreFiles: [
      'modules/workspaces/retention.ts',
      'modules/export/core-export.ts',
      'modules/export/core-personal-export.ts',
    ],
  },
};

/**
 * The enum types of the core that a module's set may alter, as `set:type`: `ALTER TYPE ... ADD VALUE` changes
 * what the core's columns accept without changing a column, so `CORE_COLUMNS_A_SET_CHANGES` does not see it. The
 * cells test fails for a change that is not here, and the entry names the set, so another set altering the same
 * type fails too. **This list may only shrink**: `chat:notification_type` is the one that exists today
 * (`migrations/chat/0003_message_reminders.sql` adds `'reminder'` to the core's `notifications.type`).
 */
export const CORE_ENUMS_A_SET_CHANGES: readonly string[] = ['chat:notification_type'];
