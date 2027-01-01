import type {
  AuditFilter,
  QuestionFilters,
  SearchFilters,
  SharedFilters,
  InvitationRecipientQuery,
  MyWorkList,
  WorkItemState,
} from '@purlay/types';
/**
 * The names of the cache's entries, spelled once.
 *
 * A query key is how a socket frame finds what it must update, so the keys are a
 * contract between the screens that read and the code that writes: one function
 * per family, no string built at a call site. The first element is the family and
 * the rest narrow it, so a family can be addressed whole (`['channels']`) when a
 * frame names a channel and not the workspace it is in.
 */
export const keys = {
  // The server administrator's console (`features/administration`, the server settings): one family, so a change
  // to the server can name the whole of it (`keys.server`) or one screen's read.
  server: ['server'] as const,
  serverSettings: ['server', 'settings'] as const,
  serverOverview: ['server', 'overview'] as const,
  serverOperations: ['server', 'operations'] as const,
  serverBackups: ['server', 'backups'] as const,
  /** The reports of one workspace, or of the whole `server`, open or decided on (D-479). */
  reports: (whose: string, status: 'open' | 'closed') => ['reports', whose, status] as const,
  serverAudit: ['server', 'audit'] as const,
  serverMailTest: ['server', 'mail-test'] as const,
  serverModules: ['server', 'modules'] as const,
  serverPush: ['server', 'push'] as const,
  serverPreferences: ['server', 'preferences'] as const,
  serverWaitingLetters: ['server', 'waiting-letters'] as const,
  serverWorkspace: (id: string) => ['server', 'workspace', id] as const,
  serverOwnerCandidates: (id: string) => ['server', 'owner-candidates', id] as const,
  serverWorkspaces: (filter: unknown, after: unknown) =>
    ['server', 'workspaces', filter, after] as const,
  serverUsers: (filter: unknown, after: unknown) => ['server', 'users', filter, after] as const,
  serverPasswordLinks: ['server', 'password-links'] as const,
  serverPasswordLinksPage: (after: unknown) => ['server', 'password-links', after] as const,
  serverUser: (id: string, after: unknown) => ['server', 'user', id, after] as const,
  serverAuditPage: (filter: unknown, after: unknown) => ['server', 'audit', filter, after] as const,
  serverAuditPeople: (filter: unknown, after: unknown) =>
    ['server', 'audit-people', filter, after] as const,
  companyDomains: (workspaceId: string, userId: string) =>
    ['company-domains', workspaceId, userId] as const,
  companyConnections: (workspaceId: string, userId: string) =>
    ['company-connections', workspaceId, userId] as const,
  myCompanyIdentities: (workspaceId: string, userId: string) =>
    ['my-company-identities', workspaceId, userId] as const,
  companySignInOptions: (workspace: string) => ['company-sign-in-options', workspace] as const,
  shared: (workspaceId: string, filters?: SharedFilters) =>
    filters === undefined
      ? (['shared', workspaceId] as const)
      : (['shared', workspaceId, filters] as const),
  webLinkPreviews: (channelId: string) => ['web-link-preview', channelId] as const,
  webLinkPreview: (channelId: string, messageId: string, url: string) =>
    ['web-link-preview', channelId, messageId, url] as const,
  me: ['me'] as const,
  quietHours: ['me', 'quiet-hours'] as const,
  /** Whether the caller is emailed about what they missed (D-240). */
  /** The words a workspace does not allow (D-480), read by its owners and admins alone. */
  forbiddenWords: (workspaceId: string) => ['forbidden-words', workspaceId] as const,
  missedMail: ['me', 'missed-mail'] as const,
  /** The people the caller blocks, for the whole server (D-478). */
  blocks: ['me', 'blocks'] as const,
  /** The ways the caller signs in, and the GitHub account connected (D-176). */
  mySignIn: ['my-sign-in'] as const,
  /** Where the caller is signed in (D-193). */
  mySessions: ['my-sessions'] as const,
  /** The version this server runs, and the newest release as it learned it (D-248). */
  latestRelease: ['latest-release'] as const,
  /** The notes of the release the server runs, read from what the build carries (D-248). */
  releaseNotes: (version: string) => ['release-notes', version] as const,
  /** Which ways in this server offers (D-138 §6). */
  authMethods: ['auth-methods'] as const,
  waitingLink: ['waiting-link'] as const,
  /** Whether the server is open to setup (D-179 §4). */
  setupStatus: ['setup-status'] as const,
  /** A sign-in link's address, read before it is spent (D-138 §4). */
  emailSignIn: (token: string) => ['email-sign-in', token] as const,
  passwordReset: (token: string) => ['password-reset', token] as const,
  passwordLink: (token: string) => ['password-link', token] as const,
  emailChange: (token: string) => ['email-change', token] as const,
  members: (workspaceId: string) => ['members', workspaceId] as const,
  /** Guest directory pages belong to member invalidation, including reconnect and other administrators' edits. */
  guests: (workspaceId: string, search?: string) =>
    search === undefined
      ? (['members', workspaceId, 'guests'] as const)
      : (['members', workspaceId, 'guests', search] as const),
  guestInvitationAvailability: (workspaceId: string) =>
    ['guest-invitation-availability', workspaceId] as const,
  channelMembers: (channelId: string) => ['channel-members', channelId] as const,
  channels: (workspaceId: string) => ['channels', workspaceId] as const,
  channelGroups: (workspaceId: string) => ['channel-groups', workspaceId] as const,
  messages: (channelId: string) => ['messages', channelId] as const,
  /**
   * The feed around one message, which a link opens (D-149). Under the channel's own key, so what
   * edits a channel's messages — a reaction, an edit, a channel let go — reaches it too.
   */
  messagesAround: (channelId: string, messageId: string | null) =>
    ['messages', channelId, 'around', messageId] as const,
  thread: (messageId: string) => ['thread', messageId] as const,
  /** Whether the caller follows a root's thread (D-161): theirs alone, so not under `thread`. */
  threadFollow: (rootId: string) => ['thread-follow', rootId] as const,
  followedThreads: (workspaceId: string, unreadOnly = false) =>
    ['followed-threads', workspaceId, unreadOnly] as const,
  /** The workspace's open questions, or one channel's (`UX.md` §2): one prefix, so a change to a thread reaches both. */
  unresolved: (
    workspaceId: string,
    channelId: string | null = null,
    filters: QuestionFilters = {},
  ) =>
    Object.keys(filters).length > 0
      ? (['unresolved', workspaceId, channelId, filters] as const)
      : channelId === null
        ? (['unresolved', workspaceId] as const)
        : (['unresolved', workspaceId, channelId] as const),
  /**
   * A workspace's inbox; `unread` is the same inbox read with `unreadOnly`, and a category (D-208)
   * one more segment — all under the same prefix, so one frame reads every view again.
   */
  notifications: (workspaceId: string, filter?: 'unread', category?: string) => {
    const base =
      filter === undefined
        ? (['notifications', workspaceId] as const)
        : (['notifications', workspaceId, filter] as const);
    return category === undefined ? base : ([...base, category] as const);
  },
  /** What modules told the person in a workspace, the core's inbox (D-286): every view of it under this prefix. */
  inbox: (workspaceId: string) => ['inbox', workspaceId] as const,
  /**
   * A channel's new messages past a read position (D-216), keyed by the position: read elsewhere, it is another list. A new
   * message is no other list but more of this one, so what is shown stays while it is asked again (#2560).
   */
  unreads: (channelId: string, position: string | null) =>
    ['unreads', channelId, position ?? 'start'] as const,
  unreadsFor: (channelId: string) => ['unreads', channelId] as const,
  /** One message, read for the card a link to it is drawn as (D-217). */
  message: (messageId: string) => ['message', messageId] as const,
  /** What one person sent in a workspace, newest first (D-215): search narrowed to them. */
  sent: (workspaceId: string, userId: string) => ['sent', workspaceId, userId] as const,
  /** The caller's own scheduled messages in a workspace ("Send later"): pending and failed, never another person's. */
  scheduled: (workspaceId: string, userId: string) => ['scheduled', workspaceId, userId] as const,
  /** An attachment's words, read to preview it (D-210): a file never changes, so it is read once. */
  attachmentText: (attachmentId: string) => ['attachment-text', attachmentId] as const,
  /** The inbox's newest page, read when an open tab in the background tells of one (D-148). */
  newestNotifications: (workspaceId: string) => ['notifications', workspaceId, 'newest'] as const,
  search: (
    workspaceId: string,
    words: string,
    channelId: string | null,
    authorId: string | null,
    filters: SearchFilters = {},
  ) =>
    Object.keys(filters).length === 0
      ? (['search', workspaceId, words, channelId, authorId] as const)
      : (['search', workspaceId, words, channelId, authorId, filters] as const),
  savedSearches: (workspaceId: string) => ['saved-searches', workspaceId] as const,
  /** The workspace-wide find for some words (D-285), as the palette asks it. */
  find: (workspaceId: string, words: string) => ['find', workspaceId, words] as const,
  invitation: (token: string) => ['invitation', token] as const,
  invitationRecipients: (workspaceId: string, filter?: InvitationRecipientQuery) =>
    filter === undefined
      ? (['invitation-recipients', workspaceId] as const)
      : (['invitation-recipients', workspaceId, filter] as const),
  invitationDeliveries: (workspaceId: string, recipientId: string) =>
    ['invitation-deliveries', workspaceId, recipientId] as const,
  invitations: (workspaceId: string) => ['invitations', workspaceId] as const,
  archivedChannels: (workspaceId: string) => ['archived-channels', workspaceId] as const,
  githubIntegration: (workspaceId: string) => ['github-integration', workspaceId] as const,
  githubApp: (workspaceId: string) => ['github-app', workspaceId] as const,
  githubRepositories: (workspaceId: string) => ['github-repositories', workspaceId] as const,
  /** A channel's repository feeds, an owner's or an admin's to read (D-134). */
  githubFeeds: (channelId: string) => ['github-feeds', channelId] as const,
  incomingWebhooks: (channelId: string) => ['incoming-webhooks', channelId] as const,
  /** Who among a workspace's members is online, as read at an epoch (D-136). */
  presence: (workspaceId: string, epoch: number) => ['presence', workspaceId, epoch] as const,
  /** What one message said before each edit (D-135). */
  messageVersions: (messageId: string) => ['message-versions', messageId] as const,
  /** The trail as narrowed (D-222); every filter of a workspace under the one prefix. */
  audit: (workspaceId: string, filter: AuditFilter) => ['audit', workspaceId, filter] as const,
  /** How long a workspace keeps its history, an owner's to read (D-139 §4). */
  retention: (workspaceId: string) => ['retention', workspaceId] as const,
  /** How long a channel keeps its history beside its workspace's, an owner's to read (D-225). */
  channelRetention: (channelId: string) => ['channel-retention', channelId] as const,
  storage: (workspaceId: string) => ['storage', workspaceId] as const,
  /** An owner's own exports of a workspace (D-140). */
  exports: (workspaceId: string) => ['exports', workspaceId] as const,
  /** The caller's own exports of their data (D-241): the person's, in no workspace. */
  myExports: ['my-exports'] as const,
  unfurl: (workspaceId: string, url: string) => ['unfurl', workspaceId, url] as const,
  pushKey: ['push-key'] as const,
  /** Every view of a person's saved messages in a workspace: the ids, and each state's pages. */
  saved: (workspaceId: string) => ['saved', workspaceId] as const,
  savedIds: (workspaceId: string) => ['saved', workspaceId, 'ids'] as const,
  /** The caller's pending message reminders in a workspace, as the server lists them. */
  reminders: (workspaceId: string) => ['reminders', workspaceId] as const,
  /** A workspace's work items, every page of every list (D-364). */
  workItems: (workspaceId: string) => ['work-items', workspaceId] as const,
  /** One item read whole, as its panel reads it: in the items' family. */
  workItem: (workspaceId: string, itemId: string) =>
    ['work-items', workspaceId, 'one', itemId] as const,
  /** One project's items in the compact shape, with its fields (D-366): in the items' family, as the project itself. */
  projectSnapshot: (workspaceId: string, projectId: string) =>
    ['work-items', workspaceId, 'snapshot', projectId] as const,
  /** A project's fields' definitions alone, read when only they moved (D-514). */
  projectFields: (workspaceId: string, projectId: string) =>
    ['work-items', workspaceId, 'fields', projectId] as const,
  /** One project with its types and statuses. */
  project: (workspaceId: string, projectId: string) =>
    ['work-items', workspaceId, 'project', projectId] as const,
  /**
   * The projects' overview against the viewer's day, and the archived projects: in the items' family, so a change to any
   * item reads a project's health and the sidebar's counts again.
   */
  projectOverview: (workspaceId: string, today: string, depth: 'health' | 'cause' = 'health') =>
    ['work-items', workspaceId, 'overview', today, depth] as const,
  archivedProjects: (workspaceId: string) => ['work-items', workspaceId, 'archived'] as const,
  /** What was deleted from a project (D-508), or of the items in none: read again with any item, as one deleted lands there. */
  trash: (workspaceId: string, projectId: string | null) =>
    ['work-items', workspaceId, 'trash', projectId ?? 'none'] as const,
  /** The caller's own open work with its placements (D-386), in the items' family: a change to any item reads it again. */
  myWork: (workspaceId: string) => ['work-items', workspaceId, 'my-work'] as const,
  /**
   * The items the caller made or follows (D-532), each list's open and done apart, in the items' family as `myWork` is:
   * `myWorkLists` is all of them, or one list's.
   */
  myWorkLists: (workspaceId: string, list?: MyWorkList) =>
    ['work-items', workspaceId, 'my-work-list', ...(list === undefined ? [] : [list])] as const,
  myWorkList: (workspaceId: string, list: MyWorkList, state: WorkItemState) =>
    ['work-items', workspaceId, 'my-work-list', list, state] as const,
  /**
   * The caller's work done since a day (Done lately, D-413), beside `myWork` and not under it: a placement reads `myWork` again,
   * which changes nothing done, while a finish or a reopening, a change to any item, reads this again.
   */
  myWorkDone: (workspaceId: string, since: string) =>
    ['work-items', workspaceId, 'my-work-done', since] as const,
  /**
   * Fikirler (D-450), a family of its own beside the items': a list (a view, its order and filters), one idea with its notes and
   * history, and what the rail counts. A decision reads every list again; the rail's count is read again when an idea is opened.
   */
  ideas: (workspaceId: string) => ['ideas', workspaceId] as const,
  ideaList: (workspaceId: string, view: string, sort: string, kind: string, source: string) =>
    ['ideas', workspaceId, 'list', view, sort, kind, source] as const,
  idea: (workspaceId: string, ideaId: string) => ['ideas', workspaceId, 'idea', ideaId] as const,
  ideaSummary: (workspaceId: string) => ['ideas', workspaceId, 'summary'] as const,
  /** The idea a chat message became, or `null` (D-460): under the family, so a change to the ideas reads it again. */
  ideaOfMessage: (workspaceId: string, messageId: string) =>
    ['ideas', workspaceId, 'message', messageId] as const,
  /** The idea a work item came from, or `null`, for the item panel's link back to it: under the family, as the message's. */
  ideaOfWorkItem: (workspaceId: string, itemId: string) =>
    ['ideas', workspaceId, 'work-item', itemId] as const,
  /**
   * What one id a text refers to is for this reader (D-391), under the workspace's items: a change to an item that refreshes
   * them refreshes the chips, and an access change that forgets them forgets these. `null` is an id the reader may not see.
   */
  referencedItem: (workspaceId: string, itemId: string) =>
    ['work-items', workspaceId, 'reference', itemId] as const,
  /** What the item picker offers for the words typed (D-393), in the items' family: an item's change reads it again. */
  referenceCandidates: (workspaceId: string, words: string) =>
    ['work-items', workspaceId, 'reference-candidates', words] as const,
  /** An item's "Mentioned in" from projects and from chat (D-395), in the items' family: a change to an item reads them again. */
  itemMentions: (workspaceId: string, itemId: string) =>
    ['work-items', workspaceId, 'mentions', itemId] as const,
  messageMentions: (workspaceId: string, itemId: string) =>
    ['work-items', workspaceId, 'message-mentions', itemId] as const,
  /** The workspace answered the resolve as a route nobody has (a guest let into chat alone): its texts draw labels. */
  referencesClosed: (workspaceId: string) =>
    ['work-items', workspaceId, 'references-closed'] as const,
  /** The Overview's dashboard, in the items' family too: a change to any item reads it again. */
  projectDashboard: (workspaceId: string, today: string, zone: string) =>
    ['work-items', workspaceId, 'dashboard', today, zone] as const,
  /** The recorded week (D-375), in the items' family too: a change to any item may have written a line. */
  projectEvents: (workspaceId: string, today: string, zone: string) =>
    ['work-items', workspaceId, 'events', today, zone] as const,
  /** A project's saved views and its defaults (D-377): not in the items' family, as no change to an item touches them. */
  projectViews: (workspaceId: string, projectId: string) =>
    ['project-views', workspaceId, projectId] as const,
  /**
   * The list over every project (D-550), one entry per thing asked of it, in the items' family: a change to any item reads it
   * again. Without `asked`, every one of them.
   */
  allItems: (workspaceId: string, asked?: object) =>
    ['work-items', workspaceId, 'all-items', ...(asked === undefined ? [] : [asked])] as const,
  /** The workspace's own saved views (D-547): not in the items' family, as no change to an item touches them. */
  workspaceViews: (workspaceId: string) => ['workspace-views', workspaceId] as const,
  /** A project's item templates (D-516): not in the items' family, as no change to an item touches them. */
  projectItemTemplates: (workspaceId: string, projectId: string) =>
    ['project-item-templates', workspaceId, projectId] as const,
  /** A project's items that repeat (D-521), for their window: not in the items' family, as each keeps a copy of its own. */
  projectItemRepeats: (workspaceId: string, projectId: string) =>
    ['project-item-repeats', workspaceId, projectId] as const,
  /** How one item repeats (D-521), for its window: not in the items' family, as a change to an item does not touch the copy it keeps. */
  itemRepeat: (workspaceId: string, itemId: string) =>
    ['project-item-repeat', workspaceId, itemId] as const,
  /** The person's own reminders on an item (D-522), in the items' family: a due date that moves takes what is counted from it along. */
  itemReminders: (workspaceId: string, itemId?: string) =>
    ['work-items', workspaceId, 'reminders', ...(itemId === undefined ? [] : [itemId])] as const,
  /** All of the person's over the workspace, on open items or on the others; in their items' family, read again as one is told. */
  myItemReminders: (workspaceId: string, items?: 'open' | 'finished') =>
    [
      'work-items',
      workspaceId,
      'reminders',
      'all',
      ...(items === undefined ? [] : [items]),
    ] as const,
  /** A list behind one of the dashboard's numbers. */
  projectDashboardItems: (workspaceId: string, today: string, drill: string) =>
    ['work-items', workspaceId, 'dashboard-items', today, drill] as const,
  /** A channel's files, every page (D-129). */
  files: (channelId: string) => ['files', channelId] as const,
  /** A channel's pins: the list, and the ids that mark them (D-130). */
  pins: (channelId: string) => ['pins', channelId] as const,
  /** A channel's bookmarks, under its header (D-218). */
  bookmarks: (channelId: string) => ['bookmarks', channelId] as const,
  /** A channel's incident, and its timeline under it (D-137). */
  incident: (channelId: string) => ['incident', channelId] as const,
} as const;

/** The families, for the code that addresses one of them whole. */
export const families = {
  shared: ['shared'] as const,
  reports: ['reports'] as const,
  webLinkPreviews: ['web-link-preview'] as const,
  followedThreads: ['followed-threads'] as const,
  unreads: ['unreads'] as const,
  search: ['search'] as const,
  saved: ['saved'] as const,
  reminders: ['reminders'] as const,
  files: ['files'] as const,
  channels: ['channels'] as const,
  channelGroups: ['channel-groups'] as const,
  messages: ['messages'] as const,
  thread: ['thread'] as const,
  unresolved: ['unresolved'] as const,
  notifications: ['notifications'] as const,
  inbox: ['inbox'] as const,
  pins: ['pins'] as const,
  incident: ['incident'] as const,
  messageVersions: ['message-versions'] as const,
  members: ['members'] as const,
} as const;
