# Purlay — Personal Data for Operators (`DATA.md`)

For the person who runs a Purlay instance and must answer for the data in it: what the instance
holds about people, why, for how long, and how to keep a retention window and carry out an erasure.
It is what D-28 says a self-hoster needs to write their own records and contracts, not a contract
itself. **The operator is the controller of everything here; the project is not a party, processes
none of it, and signs nothing** (`DECISIONS.md` D-28). The rules this document describes are owned
elsewhere — retention, erasure and export by `DECISIONS.md` D-27, D-139, D-140 and D-141, the
variables by `CONFIG.md` — and are pointed to, not restated.

---

## 1. Who receives what

**The project receives nothing.** An instance sends no telemetry, no analytics and no usage report
anywhere, and has no account with the project to report to. The project has no subprocessors because
it processes no data.

**The instance talks to these, each because the operator configured it or a person used it:**

| Party | What it receives | When |
|---|---|---|
| GitHub | The sign-in exchange; with a workspace's token, the API reads for an unfurl. A repository feed is GitHub sending events in, not the instance asking | Sign-in (D-11); a pasted pull request or issue link (D-23); a repository feed (D-134) |
| GitHub's avatar host | Each reader's browser asks it for the avatars on the page, directly | Every page with a person's avatar, until avatars are served through the image proxy (`TODO(#110)` in `edge.ts`) |
| The object store | Every attachment's bytes and its thumbnail; an owner's export archive; a person's export of their own data | Each upload; each export (D-109, D-140, D-241). The operator's own store, or the one they chose (`CONFIG.md`) |
| A browser's push service (Apple, Google, Mozilla) | An encrypted notice only the device can read: who and why, never what was written. The service sees its size and the device's address | Whatever the person's inbox would show — a mention, a direct message, a thread reply, a group or a channel at their notification level — to a device that subscribed (D-126, D-29) |
| The SMTP relay | A sign-in link, to the address asked for; a letter about what a person missed — the workspace and conversation names, who wrote, and a short excerpt of each message they can still read — to their own address | Email sign-in, when `SMTP_URL` is set (D-138); at most hourly, only to a person who turned it on (D-240) |
| An error tracker | The API's `error` lines, without anything on the never-logged list | Only when `ERROR_TRACKING_DSN` is set (D-96) |
| Any other web server | A request from the instance, never from the reader's browser | An image a message links to, fetched through the image proxy (D-39) |

Each of those is a processor or a recipient of the operator's, to be named in their own records.

**A person's id in a proxy's access log.** A browser's socket says whom its page is for in the address,
`/ws?person=<id>` (D-82): the id alone, which is random and opens nothing. The proxy of
`docker-compose.production.yml` leaves every query out of its log. Another proxy in front of the API, nginx and Nginx Proxy
Manager among them, usually writes the whole address, so its log then links that id to a device's address and the times it
connected. It is personal data under the operator's own retention of that log.

---

## 2. The data map

Every table the instance has, what it holds about a person, why, and how long. **Bound by a test**
(`scripts/data-map.test.ts`): a table the migrations add fails the build until it has its row here.

"Retention" below means the workspace's history window, which an owner sets ("Keep history…",
D-139 §4) and `purge:retention` applies nightly (D-27 §1, D-139 §1–3); forever by default.
"Erasure" means a person's own account erasure (D-139 §5); "content erasure" the operator's command
(D-139 §7). A backup holds whatever was in the database and the bucket when it was taken, until it
is rotated out (§4).

What becomes of a table's rows on a person's erasure, and how long they live, is also decided in code, table by
table, in `packages/db/src/table-lifecycle.ts`: a table without that decision does not compile, and its test holds
the list to every owned table. This map is the operator's reading of it, not what holds it.

Erasure keeps the `users` row, anonymised, so no key to it that says `ON DELETE SET NULL` or `CASCADE` ever fires. Wherever
a row below says who made, added, pinned, declared, connected or requested something, that stays, naming the anonymised
account (D-256); only what a step of the erasure or a hook of a module deletes or clears goes. No table is marked in the
code as a known gap any longer. What an append-only trail keeps of a person's own data is said in its row below.

| Table | Personal data | Why | How long |
|---|---|---|---|
| `workspace_admission_controls` | Native person/workspace, initialisation, current projection and retained local block | Core; prevent replay from fabricating manual membership | Retained with the workspace after account anonymisation; grants no access alone |
| `workspace_access_sources` | Exact person, manual/directory origin, admission and authorization revision | Core; reconcile source-specific native access | Deleted on account erasure; otherwise retained until workspace/source removal |
| `workspace_access_roles` | Workspace role name and finite actions; no person reference | Core; named delegated capabilities | Retained until removed with workspace; personal erasure leaves definitions |
| `workspace_access_groups` | Workspace access-group name, manual/directory identity; no person reference | Core; source-scoped group contributions | Retained until removed with workspace; personal erasure leaves definitions |
| `workspace_access_group_members` | Exact person/source contribution to a workspace access group | Core; project source-scoped group membership | Deleted on account erasure or parent source/group removal |
| `workspace_access_role_grants` | Role and exact source/group reference, indirectly naming members | Core; finite scoped delegation | Deleted with parent source/group on erasure; workspace deletion removes the remainder |
| `workspace_member_capabilities` | Person/workspace, finite action and projection revision | Core; current native capability projection | Deleted on account erasure or native membership removal |
| `workspace_directories` | Workspace directory name, company connection and claim mapping; no person reference | Core; verified directory configuration | Retained until removed with workspace; personal erasure leaves configuration |
| `workspace_directory_credentials` | Directory-scoped bearer hash, expiry, revocation and last use; no raw bearer | Core; authenticate scoped directory operations | Expires or is revoked; removed with parent directory; personal erasure leaves configuration |
| `workspace_directory_identity_links` | Exact canonical person and verified directory external ID/consent origin | Core; prevent email-based account takeover | Deleted on account erasure or parent directory removal |
| `workspace_directory_native_initializations` | Immutable first native binding reference for an exact person-directory link | Core; prevent bootstrap replay after native session or binding cleanup | Deleted with identity link on account erasure or directory removal |
| `workspace_directory_scim_bindings` | Connection/domain scope and bounded decommission progress; no person-owned profile | Core; pinned native SCIM directory lifecycle | Retained with directory until scoped purge; personal erasure leaves directory binding |
| `workspace_directory_scim_tombstones` | Deleted directory external ID, canonical person reference and native profile snapshot | Core; pinned native SCIM resource deletion/reprovision rules | Deleted on account erasure or exact directory purge |
| `workspace_directory_scim_subjects` | Canonical person and optional native profile-source reference | Core; pinned native SCIM canonical subject | Deleted on global account erasure; an unrelated workspace purge preserves the shared subject |
| `workspace_directory_scim_users` | Exact directory person resource, external ID and preserved provider attributes | Core; pinned native SCIM protocol resource | Deleted on account erasure or exact directory purge |
| `workspace_directory_scim_grants` | Directory resource/person and explicit native role contribution | Core; pinned native SCIM grant bookkeeping | Deleted on account erasure or parent resource/exact directory purge |
| `workspace_directory_scim_groups` | Directory-owned group name and exact external/resource identifiers; no direct person reference | Core; pinned native SCIM group identity | Retained until removed with directory; personal erasure leaves group definition |
| `workspace_directory_scim_group_members` | Exact directory resource membership in a native SCIM group | Core; pinned native SCIM group member bookkeeping | Deleted with person resource on account erasure or parent/exact directory purge |
| `channel_access_controls` | Person/channel initialisation and projection revision | Chat; prevent projected membership from becoming manual provenance | Deleted on account erasure; otherwise retained with channel |
| `channel_access_group_mappings` | Workspace access group and exact non-DM channel; no direct person reference | Chat; source-group channel scope | Retained until parent channel/group removal; personal erasure leaves mapping |
| `channel_access_member_grants` | Person/channel and exact manual/source/group admission contribution | Chat; reconcile current native channel membership | Deleted on account erasure or parent control/source/group removal; explicit leave removes own grants |
| `channel_access_role_grants` | Role and exact channel/source/group reference, indirectly naming members | Chat; finite channel capability delegation | Deleted with parent source/group on erasure; channel/workspace deletion removes remainder |
| `channel_member_capabilities` | Person/channel, finite management action and projection revision | Chat; current native scoped capability projection | Deleted on account erasure or native channel membership removal |
| `message_shared_links` | Rendered source URLs and plain labels | Find a currently readable conversation link | Rebuildable; removed with source tombstones/content erasure or hard deletion; source author anonymisation applies (D-306) |
| `message_record_references` | Which messages refer to which work item, by id only (no title, no label) | An item's "Mentioned in", filtered by what the reader may see (D-391) | Rebuildable from the body; removed with the message's tombstone, content erasure or hard deletion, and by an edit that drops the reference |
| `message_shared_jobs` | Source message and scope identifiers, when queued | Capture every writer and recover derived indexing after restart | Deleted after projection; source deletion cascades, account erasure follows the anonymised source (D-306) |
| `shared_link_backfill` | No person/content; one internal cursor | Durably enqueue historical intervals once | Bounded singleton retained for restart safety (D-306) |
| `users` | GitHub id, username, display name, avatar address, email, whether it is verified, whether they run the server, whether and since when it is suspended (D-233), whether a password sign-in asks for a second step (D-236), since when they asked to be emailed about what they missed (D-240), when an administrator's link last gave the account a password and when they dismissed the notice of it (D-503), when an administrator decided on the account, whether they are mailed, as an administrator, that accounts wait, when a letter was last tried and up to when it told them (D-559), when a letter to the address last signed them in (D-562), language, title, time zone, status (its words, emoji and when it clears itself, D-330), when last seen | Who the person is, and how they sign in | Until erasure, which clears or replaces every one of these but the interface language (D-139 §5) |
| `sessions` | When, from which address and with which browser the person signed in, and the name of the Mac the native application signed in on | Keeping them signed in, listing where (by name and time, never address or browser) and ending one place from another (D-11, D-81, D-193). The last use of an open session, by the hour, is shown to the server's administrators (#2530) | Deleted when the session ends — sign-out, sign-out everywhere, a password reset, erasure (D-179), or the server's lifetime policy when it is next presented (D-244) — and within the hour once expired (`sweep:sessions`); `SESSION_TTL_DAYS` at most |
| `accounts` | GitHub's id for the person, or a password's hash (the library's scrypt, on the `credential` row — the setup's administrator's, or one the person chose, D-481), and when each way last signed in (D-562); never a password, never a provider's token | How a person signs in, one row for each way (D-179), shown to them alone; their own export has which ways, since when and when last, never the hash or the provider's id | Until erasure, which deletes them — the password's hash with them; with the user. A password a person chose goes when single sign-on is linked to the account (D-481), and GitHub's or Google's row when the person removes it (D-507) |
| `two_factors` | An authenticator app's key and the unused backup codes, both sealed under the server's derived secret; whether the key was confirmed; the count of wrong codes in a row and until when the step is locked | Two-step verification for an account with a password (D-236) | Until it is turned off, the server's `admin:reset-password`, or erasure, each of which deletes the row; with the user. Never exported, never shown again after it is made |
| `verifications` | An email address, and a one-time token's value | Sign-in links and the other short-lived tokens the sign-in library issues, a second step's challenge among them (D-179, D-236), the challenge of a sign-in with a passkey, under a digest of a token only the browser holds and naming nobody, for five minutes (D-566), the challenge of a passkey that is being added, with the id of the session that asked, under the person's id, one a person and for five minutes (D-566), an administrator's link to choose a password with the ids of the account and of who made it, or, for a person who has no account yet, their address, the name the administrator typed and the letter's language, for at most twenty-four hours (D-503), a password-reset link of Purlay's own — its digest and the account's id, thirty minutes (D-363) — and, for ten minutes, a GitHub, Google or single sign-on identity that waits for the account's code before it is linked: its id, the address, and from GitHub the login, name and picture's address (D-506); for twenty-five minutes, that GitHub or Google was removed from an account, by the account's id (D-507); and, for as long as the session would have lived, that a denial ended it, by the session token's digest and the account's id, deleted when it is told (D-559) | Deleted by the library when used, and on erasure when its value holds the person's address or id. Every row within the hour after it expired, whatever its identifier (a link, a reset, the state of an abandoned GitHub round trip), by `sweep:email-sign-ins`, which runs every hour; a row not yet expired is never swept |
| `rate_limits` | A client address, with the path it asked for; for sign-in links, a digest of an email address or of a client address with a count; for wrong passwords, a digest of an address with a digest of the client's network (an IPv4 address or an IPv6 /64), and the network's digest, with a count; for invitation e-mails, a person's id or a workspace's id with a count; for a first password, the person's id with a count; and, for links to choose a password, the id of the administrator who made them and a digest of the address they are for, each with a count (D-503); for changes of an account's address, the person's id and a digest of the address asked for, each with a count (D-565); for sign-ins with a passkey, the network's digest with a count; and, for passkeys added, the person's id with a count (D-566) | Counting sign-in attempts and links asked for, and the invitation e-mails sent in a day, so a restart does not hand them back (D-138 §7, D-179 §5) | Deleted by `sweep:email-sign-ins` once `last_request` is a day old — a day past the library's windows, and a day after a sign-in counter's hour closed; an address's link counter, its wrong-password counters, the person's invitation counter, their first-password counter, both counters of links to choose a password, both of changes of address and that of passkeys added, on erasure |
| `email_changes` | The address a person asked their own account to have, the session that asked, and the SHA-256 of the one link that gives it, never the link (D-565) | Changing the address only once the new mailbox has answered; shown to the person alone | An hour: deleted when the link is used, the change is given up or replaced, or the session that asked ends; an expired one by `sweep:email-sign-ins`; on erasure. Never exported |
| `passkeys` | For each key a person's device signs in with: the authenticator's name for it and its public key, its counter, how it is reached, the server's host it was made for, the name the person gave it, when it was added and last used (D-566); never the private key, which stays on the device | Signing the person in; their own export has the name and the days | Until the person removes it, or erasure, which deletes it; one an earlier release's erasure left, by `sweep:email-sign-ins` |
| `push_subscriptions` | A device's push endpoint and keys, per session | Telling that device what needs its person (D-126) | Until unsubscribed, refused by the push service, or its session ends; on erasure |
| `apns_subscriptions` | An APNs device token, registration time, generation and provider scope, per session | Telling an iOS device what needs its person (D-342) | Until unsubscribed or the session is deleted, including on account erasure |
| `push_intents` | Source occurrence, original notification for a repeat, recipient/workspace/module IDs, admission, Web Push cancellation and expiry | Recovering pending browser and APNs pushes after failure or restart (D-307, D-342, D-358) | Ordinary pushes expire after one day and urgent repeats at the end of their slot. Indexed batches sweep expired receipts. Workspace/user cascades and explicit account erasure. Operational state excluded from both exports |
| `push_deliveries` | Intent/device/generation/session IDs, provider-specific subscription reference, lease and bounded attempt/result metadata | Per-device push recovery (D-307, D-342); no copied endpoint, APNs token, keys or content | With intent/subscription, including session → subscription cascade; eight attempts within original expiry. Operational state excluded from exports |
| `push_notice_budgets` | Recipient/module/kind and admission timestamps | Shared notification admission across nodes/restarts (D-307) | Stale after one day without live work; swept, deleted on account erasure and cascaded with user. Operational state excluded from exports |
| `workspaces` | Who made it; its name and avatar; while the server's administrator has it suspended, who did and the reason they typed, which may name people (D-569); the time zone its days are read in, as an owner or admin set it; the words they do not allow in it (D-480), which no export holds | The workspace itself | For the life of the instance. Deleted by an owner, everything in it is erased a week later (§4, D-242) and the row stays, with its name, as what the trails refer to. The reason of a suspension goes with its lift; whoever gave it is said by the id of their account, whose row keeps no name once it is erased |
| `workspace_members` | Who is in which workspace, their role, their Deep Work | Membership and permission (D-3) | While they are a member; kept, anonymised, after erasure |
| `workspace_identity_domains` | Workspace-owned company domain and public DNS challenge proof; no person reference | Verified workspace company sign-in configuration (D-308) | Workspace lifetime. Excluded from chat and personal exports |
| `workspace_identity_connections` | Workspace-owned provider issuer, client ID, sealed write-only client secret and tested revision; no person reference | Workspace-owned company sign-in (D-308) | Workspace lifetime; deletion disables and clears the secret. No provider credentials in exports |
| `workspace_identity_bindings` | Native person and exact external issuer/subject | Explicit own account linking without email matching (D-308) | Until unlink, workspace purge or account erasure; excluded from chat and personal exports |
| `workspace_identity_sessions` | Company session, exact provider/binding reference and authenticated revision | Current source authorization and revocation (D-309) | With its session; revoked on provider/binding retirement and deleted on account erasure. Excluded from exports |
| `session_authentication_evidence` | Native session owner, immutable primary method/time and retained company provenance; actual global factor revision, counter and verification time | Evaluate workspace authentication policy without promoting unknown or company evidence (D-310) | With the native session; deleted by session cascade on erasure/revocation. Provider/factor deletion cannot erase the classification. Excluded from both exports |
| `workspace_access_policies` | Last configuration actor, sign-in/MFA/session requirements and provider IDs | Workspace owner access policy (D-310) | Until workspace purge; actor names the anonymised account after erasure. Retained workspace epoch never decreases. Excluded from exports |
| `workspace_access_policy_tests` | Native member/session/revision, proposed policy, provider/recovery revisions and hashed test receipt | Bounded, owner-visible policy preview and real test before enforcement (D-310) | Short-lived, swept after expiry; session/member removal and account erasure cascade. Excluded from exports |
| `workspace_session_assurances` | Workspace/member/session, original authentication/factor revisions, activity, stored expiry and terminal reason | Enforce current policy without reviving expired or ended proof (D-310) | With native session or membership; session deletion on erasure cascades. Excluded from exports |
| `workspace_mfa_factors` | Native member's sealed workspace-only TOTP secret, state/revision, accepted counter and bounded failure lock | Passwordless company-member enrollment and workspace step-up without global credential authority (D-310) | Pending enrollment expires; retained until rotation/removal or member/workspace purge. Explicitly deleted on account erasure because memberships remain. Never exported |
| `workspace_mfa_challenges` | Hashed opaque receipt, exact native member/session/authentication/policy/factor tuple, purpose and expiry | Single-use workspace MFA and critical-operation proof (D-310) | Short-lived, swept after expiry; session/member removal cascades. Excluded from exports |
| `workspace_mfa_recovery_codes` | Hashes of factor or owner policy recovery codes, owner/factor revision and spent/revoked times | Single-use recovery with current source and owner checks (D-310) | With factor/member, until rotation/removal or workspace purge; explicitly deleted on account erasure. Never exported or shown again |
| `workspace_invitation_recipients` | Invited address, locale, creator and explicitly attested applicant/join evidence | Private invitation follow-up (D-279) | For the workspace’s life; received evidence deleted on account erasure by verified original address or applicant id; unrelated creator references anonymised. Personal export includes own received evidence; workspace export omits it |
| `workspace_invitation_mail_attempts` | Attempt ids, timestamps, invitation id, relay result and safe failure category | Manual resend, uncertainty and delivery history (D-279) | With its recipient; cascades on received-evidence erasure and explicitly removed in workspace purge. Own received evidence in personal export; no credentials or raw SMTP diagnostics |
| `workspace_invitations` | Who made an invitation link | Joining a workspace by link (D-115) | For the life of the workspace, as the record of what was offered; usable until revoked or expired |
| `channels` | Who made a channel; a direct message's two or more people (`dm_key`) | The conversation's place | For the life of the workspace |
| `channel_members` | Who is in which channel, their read position, unread counts, notification level, star | Membership and what to show as unread (D-13) | While they are a member |
| `messages` | What was written, who wrote it, question ownership, selected answer and decision note with its last writer (D-204) | The conversation | Retention; tombstoned by a delete or by content erasure (D-9, D-139 §7) |
| `message_versions` | What a message said before each edit | Edit history (D-135) | With its message's words: a delete, content erasure or retention removes them; its author may remove one |
| `attachments` | Each file's name, kind, size, and who uploaded it; the bytes in the object store | Files in the conversation (D-109) | With its message (chat's commands that delete messages drop their files first); an unsent upload after `ORPHAN_AGE_MS` (`sweep:orphans`); its bytes leave the store after the row (D-141) |
| `message_attachments` | Which message a file was sent with, and in which channel: ids only | Files in the conversation (D-109, D-250) | With its message or its file, whichever goes first (both keys cascade) |
| `mentions` | Who was mentioned in which message | Notifications and the inbox (D-12) | With its message |
| `reactions` | Who reacted to what, with which emoji | Reactions | With its message |
| `pinned_messages` | Who pinned a message | Pins (D-130) | With its message, or until unpinned |
| `channel_bookmarks` | A link a channel keeps at hand, its name, and who added it | Bookmarks (D-218) | Until removed; with the channel; who added it stays, naming the anonymised account (erasure soft-deletes the row, so the key's `SET NULL` never fires; D-256) |
| `saved_messages` | Which messages a person saved, and their state | Save for later (D-128) | Until unsaved; on erasure; with the message |
| `saved_searches` | A person’s named search filters | Personal searches (D-204), never cached results | Until removed; on account erasure; with the workspace |
| `scheduled_messages` | What a person wrote to be sent later, where, when and its retained native author session ID (D-310) | Scheduled messages, delivered by the server while clients are closed | Pending guest sends fail after guest access expires; otherwise until sent or cancelled; sent or failed rows go 30 days later; on erasure; with the channel |
| `scheduled_message_attachments` | Which unsent scheduled message holds a file: ids only | The files a scheduled message will send (D-250) | Until it is sent, edited away, cancelled or released after guest expiry; with the message or its file |
| `message_reminders` | When a person asked to be reminded of a message and the retained native author session ID (D-310) | Reminders, told in the inbox when due | Until delivered, removed or guest access expires; on erasure; with the message |
| `channel_departures` | How a person left a channel, or was taken out of it, and when: so their own `SUBSCRIBE`, refused, is told why (D-264) | The reason a channel is gone, for somebody who was in it | Until they leave or are taken out again; with the channel; on erasure; when they leave the workspace |
| `hidden_messages` | Which messages a person deleted for themselves alone, and when | Deleting a message for oneself, without changing it for anybody else | On erasure; with the message |
| `person_blocks` | Whom a person blocks, for the whole server, and since when: ids only | Blocking a person (D-478). Only the person whose list it is reads it, in no log and no audit line; in their own export, never in the blocked person's | Until they unblock; on their erasure. Where the blocked person is erased the row stays, naming the anonymised account |
| `content_reports` | Who reported whom or which message, why and in what words, a copy of the reported message's words as they stood, and who decided what | Reporting (D-479). Shown to the workspace's owners and admins and the server's administrator, never to the person it is about; in no log; in the reporter's own export without the copied words and whom it is about | 30 days after the decision, 90 where nobody decided (`sweep:reports`); with the message in the retention purge; with the workspace's purge. The copy goes on the author's content erasure, the reporter's name and note on theirs |
| `report_letters` | When a person was last mailed that reports wait for them | One letter a day at most (D-479) | On erasure |
| `work_items` | A workspace's work item: its title and markdown body, whether it is done, who it is assigned to, who made it and who last changed it (`projects/0010`: nobody for an item last changed before it, or by the server itself); when it sits in a project, the project, its type, its status and its parent, its number there (`projects/0011`: with the project's key, the item's key; items made before it numbered in the order they were made), its depth (one to three levels), its start and due dates, its priority (`projects/0012`), how many comments people wrote on it (`projects/0013`), its place among its siblings in the project's manual order (`projects/0017`: items made before it ranked in the order they were numbered), an estimate and a remaining in minutes, and the moment it was finished (for items finished before the upgrade that added it, `projects/0006`, the moment of their last change, which is approximate: the meeting view says so) | The projects module (which absorbed issues), run only where the operator chose it (D-250, D-364) | Until deleted by its creator or an admin, and then 30 days more in the trash (`projects/0033`: when, by whom, and the parent it sat under), where its workspace's members see its title and can have it put back, unless the lead or an admin deletes it for good before (`purge:trash`, every hour and in every workspace, D-508); the trash holds at most `TRASH_ITEMS_MAX` (5 000) items a project; with the workspace's purge; an erased person's assignments are cleared, and what they made stays, its words attributed to their anonymised account as a message's are, as is their name as an item's last changer (D-139 §5, D-254); a member who leaves is taken off their open items by the server, which names nobody as that change's author; its making, finishing, giving and deleting are on the audit trail by id (the ready-made items of a project made from a template are recorded by that project's `project.created`, not one entry each). Rows that issues wrote under its own name were renamed on the upgrade by `0138`: the module id `issues` became `projects` in grants, suspensions, guests' modules, undelivered facts, notices, push intents and budgets, and the quota kind `issues:rows` became `projects:items`; the audit trails, the delivery ledger and the facts already delivered or skipped keep `issues` as history |
| `work_item_comments` | A comment on a work item: its plain-text words (with the ids of the people it mentions), who wrote it, when, and when it was last changed; or the reason an item was finished over an open blocker | The projects module (D-366) | Until deleted by its author or an admin (an admin's delete is on the trail by id), or with its item; with the workspace's purge; an erased author's words stay, attributed to their anonymised account, as a message's are |
| `work_item_followers` | Who follows a work item, and since when: the people told of its comments and of its being finished or reopened | The projects module (D-366) | Until the person stops following, leaves the workspace or is erased, or the item goes; with the workspace's purge |
| `project_events` | What happened to a project, as it happened: a change of its health (with what caused it and the item or stage it names, with that item's number, so with the project's key a deleted item is still named; never its title, projects/0022), a finish or a reopen, a moved project, stage, task or sub-task due date (with the item's number, as above; a first date set is not a move), an archive or a restore, when, and who made it (nobody: the daily date check) | The Overview's recorded week, its weekly review and its exports (D-375) | As long as its project, which it goes with (projects/0022: a line holds no free text); with the workspace's purge; an erased person's lines stay, attributed to their anonymised account, as the trail's do |
| `project_events_since` | One row: when recording began | A week that starts before it is said to be recorded in part (D-375); names no person | Kept |
| `project_saved_views` | A project's saved view: its name and a folded key of it, its view type, its definition (filters, grouping, sort or sorts, hidden fields, the List table's column order and widths (D-431); ids of statuses, types and people, never free text but the name), its place in the bar, who made it, and for a personal view whose it is | The view bar above a project's tasks (D-377): a shared view for everyone on the project, a personal one for its maker alone, admins included. Shared views in the workspace export; a person's own in their own export only | With its project or its workspace; a personal view until its maker deletes it, leaves the workspace or is erased; a shared one until it is deleted, staying under an erased maker's anonymised account |
| `workspace_saved_views` | A workspace's own saved view, over the items of all its projects: its name and a folded key of it, its view type, its definition (filters, sort, hidden fields, column order and widths; ids of projects and people, never free text but the name), its place, who made it, and for a personal view whose it is | The same filters again over every project (D-547, `projects/0038`): a shared view for everyone in the workspace, a personal one for its maker alone, owners included. Shared views in the workspace export; a person's own in their own export only | With its workspace; a personal view until its maker deletes it, leaves the workspace or is erased; a shared one until it is deleted, staying under an erased maker's anonymised account |
| `work_item_links` | A link between two items of a workspace: one blocks the other, or the two are related; who made it and when | Blocked by / Blocks / Related on an item, the Blocked chip and filter, and the rule that an item does not finish over an open blocker but by its lead's recorded word (plan G2, `projects/0024`); in the workspace export, not a person's | With either of its items, or the workspace's purge; until somebody removes it; an erased maker stays named by the anonymised account |
| `project_labels` | A project's label: its name and a folded key of it, its colour, its place in the project's order, who made it and when | Labels on a project's items, a view's filter and grouping by label (D-439); in the workspace export, not a person's | With its project or the workspace's purge; until the project's lead, an owner or an admin deletes it; an erased maker stays named by the anonymised account |
| `work_item_labels` | Which labels an item wears, in its order; names nobody | As above (D-439); in the workspace export | With its item or its label, the workspace's purge, or a change of the item's labels; taken off when the item moves to another project |
| `project_fields` | A project's field: its name and a folded key of it, its kind, a number's look (style, currency, decimals), its place in the project's order, who made it and when (`projects/0031`) | The project's own columns for its items (D-457); in the workspace export, not a person's | With its project or the workspace's purge; until the project's lead, an owner or an admin deletes it; an erased maker stays named by the anonymised account |
| `project_field_options` | A select or multi-select field's option: its name and a folded key of it, its colour, its place; names nobody | As above (D-457); in the workspace export | With its field, its project or the workspace's purge; until the lead, an owner or an admin deletes it |
| `work_item_field_values` | An item's value in a field: a text, a URL, an e-mail, a number, a day, a person, or a tick | As above (D-457); in the workspace export, not a person's, a person field's included | With its item or its field, the workspace's purge, or a change of the value; taken off when the item moves to another project; a person's value stays after they leave or are erased, naming the anonymised account |
| `work_item_field_choices` | Which options an item ticks of a select or multi-select field, in its order; names nobody | As above (D-457); in the workspace export | With its item, its field or its option, the workspace's purge, or a change of the value; taken off when the item moves to another project |
| `project_item_templates` | A project's item template: its name and a folded key of it; its definition, the items it makes with their titles, descriptions, settings, dates as days and field values, and by id the types, statuses, labels, fields and people it names; its place in the project's order, who made it and when (`projects/0035`) | Making items that come back in the same form (D-516); in the workspace export, not a person's | With its project or the workspace's purge; until the project's lead, an owner or an admin deletes it; an erased maker, and a person its definition names, stay named by the anonymised account |
| `project_item_repeats` | A project's item that repeats: its own copy of what it makes, as an item template's definition is; the item it is made under, how often, its first, last and next day; since when it is paused; when the last try was refused and why, in a word; who set it and when (`projects/0036`) | Making work that comes back on its day (D-521); in the workspace export, without the name of a parent that is in the trash, not a person's | With its project or the workspace's purge; until somebody who may deletes it; an erased setter, and a person its definition names, stay named by the anonymised account |
| `project_item_repeat_runs` | The days an item that repeats was made on, each with the item made and when; names nobody | That no day is made twice (D-521); in the workspace export, without those whose item is in the trash | With its repeat, its project or the workspace's purge; the day stays, without its item, when the item is deleted for good |
| `work_item_references` | Which item's description or comment refers to which item; who wrote the reference and when | An item's "Mentioned in" (D-391); not exported, rebuilt from the descriptions and comments | With its source item, its comment or its target, the workspace's purge, or an edit that drops the reference; an erased writer stays named by the anonymised account |
| `project_view_prefs` | A person's own default view on a project: a standard view type or a saved view | Which view a project opens on for them (D-377); own export only | With the project; until they clear it, leave the workspace or are erased; cleared when its view is deleted or made somebody else's |
| `my_work_placements` | A person's own section of My work for an item assigned to them (Do today, Do next week, Do later) and its place there | Their private plan beside the item's shared due date (D-386); nobody else reads it; own export only | With the item, the workspace's purge or their account; until they unplace it, the item is given to somebody else, or they leave the workspace or are erased; kept unread while the item's project is archived |
| `work_item_reminders` | When a person asked to be reminded of a work item: a moment, or days before its due date; the due date it was last told for, and when it was set (`projects/0037`) | Reminding them (D-522); nobody else reads it or is told of it; own export only | Until removed; with the item when it is deleted for good, when they leave the workspace, on erasure, and with the workspace's purge |
| `ideas` | (D-450) An idea or a bug a person captured: its number in the workspace, title, note, a bug's severity, environment, steps and expected and actual results, where it came from (and a chat message's id), its status, its score (impact, effort, confidence, who scored it and when), its decision (Yap, Sonra or Hayır, with its reason, who decided and when, and Sonra's day of return), the idea it was merged into, and who captured it (`projects/0030`) | Fikirler: what people propose and what the team decided; in the workspace's export, and in its author's own | Until its author (while it is new) or a decider deletes it, or the workspace's purge; an erased author, scorer or decider stays named by the anonymised account |
| `idea_counters` | The last idea number given in a workspace; names nobody | The next `F-n`, never given twice | With the workspace's purge |
| `idea_votes` | Who voted for an idea, and when | An idea's count of votes | Until the person takes it back, leaves the workspace or is erased, or the idea goes; with the workspace's purge |
| `idea_followers` | Who follows an idea, and since when | The people told of what happens to an idea | Until the person stops following, leaves the workspace or is erased, or the idea goes; with the workspace's purge |
| `idea_views` | When a person last saw an idea | The deciders' count of ideas not yet seen; in the person's own export, not the workspace's | Until the person leaves the workspace or is erased, or the idea goes; with the workspace's purge |
| `idea_notes` | A note under an idea: its words, who wrote it, when, and when it was last changed | The discussion under an idea | With the idea or the workspace's purge; an erased author stays named by the anonymised account |
| `idea_events` | An idea's history, as it happened: what changed, from what to what, why, who did it (nobody for the return from Sonra), and what Geri al puts back | An idea's history and Geri al | With the idea or the workspace's purge; an erased actor stays named by the anonymised account. What Geri al puts back (`undo_state`) names by id the decider before and, for a merge, the voters and followers it added; it is read only within `IDEA_UNDO_WINDOW_MS` and stays with the line, its ids anonymised as the actor's are, in the workspace's export and never in a person's own |
| `idea_work_items` | Which work item an idea became, who made the link and when | An idea's stage, drawn from its work | With the idea, the item or the workspace's purge; an erased maker stays named by the anonymised account |
| `work_item_github_links` | The GitHub issue or pull request of an idea's work: its repository (number and name), kind, number, title and state as GitHub said them and when, whether it was opened from the item or linked, who did it and when (`projects/0032`) | The item's issue on GitHub (D-454); in the workspace export, not a person's | With its item or the workspace's purge; an erased maker stays named by the anonymised account; the issue on GitHub stays |
| `work_item_github_operations` | An attempt to open an item's issue: the person, by id; the request id; a digest of the item and repository, never the words; the repository and the marker line; how it ended | Opening an item's issue once, and finding it again when GitHub's answer was lost (D-454, as D-246 §4) | Thirty days after its last change (`sweep:github-operations`), with its item or the workspace's purge; never exported |
| `projects` | A workspace's project: its name, its key (`projects/0011`: made from the name for projects made before it) and the last number it gave an item, its description, its lead, its start and due dates, whether it is archived, the name of the template it was made from, and who made it | The projects module, run only where the operator chose it (D-364) | Until deleted; with the workspace's purge; deleting it deletes its items, types and statuses; an erased person, or a member who leaves, is taken off as its lead, and its maker stays named by their anonymised account |
| `project_types` | A project's types of item: a name, a glyph, its place in the list, and whether it may contain other items | The shape a project's items take, copied from a template (D-364); names no person | With its project |
| `project_statuses` | A project's statuses: a name, its place in the list, whether it counts as open or done, its tone and glyph (`projects/0014`: given by its place for statuses made before it), and its work-in-progress limit and mode (`projects/0028`, D-396) | The shape a project's items take, copied from a template (D-364); names no person | With its project |
| `project_templates` | A workspace's own template: a name, the types, statuses and ready-made items it copies, and who made it | Making a project in a shape the team saved (D-364) | Until deleted; with the workspace's purge; an erased maker stays named by their anonymised account |
| `channel_read_scopes` | A membership’s join floor, explicit historical unread range and independently read reply baseline | Private catch-up scope (D-282); own export only | With the membership; on account erasure; absent for unknown legacy scopes until explicitly read |
| `thread_reads` | How far a person has read each thread, and when | Private independent reply read positions (D-282); own export only | With the membership or root; on account erasure; retained when only the cursor reply is purged |
| `channel_groups` | A person's named sidebar headings, workspace and folded state | Private navigation across devices (D-284); own export only, derived name key omitted | With workspace membership; on account erasure; on workspace deletion |
| `channel_group_channels` | Which personal heading holds a channel in the person's sidebar | Private navigation (D-284); own export only | With channel membership or heading; on account erasure; not restored on rejoin |
| `channel_level_timers` | Until when a person's notification level in a channel lasts, and the level it gives way to | A channel muted for a while (D-329); own export only | With the membership; on account erasure; replaced or removed when the person chooses a level again |
| `thread_follows` | Which threads a person chose to follow, or let go | Following a thread (D-161) | Until chosen again; on erasure; with the root |
| `notifications` | What a person was told of, whether they read it, and when a letter mailed it (D-240) | The inbox (D-12), and email about what was missed | With its message; on erasure |
| `urgent_message_repeats` | Original notification ID and next slot | Device re-alert scheduling (D-358) | Twenty-minute window, or cascades with the notification. Operational state excluded from exports |
| `incidents` | Who declared and resolved an incident; its runbook and postmortem | Incident channels (D-137) | For the life of the channel; not touched by content erasure (D-139 §7) |
| `incident_updates` | Who changed an incident, and what | The incident's timeline (D-137) | With the incident |
| `incident_responders` | Who responded, and who added them | The incident's responders (D-137 §3) | With the incident |
| `audit_log` | Who did what in a workspace, from which session | The workspace's trail of who changed what (D-116) | For the life of the workspace; kept, under the anonymised person, after erasure (D-139 §5). The lines for connecting and disconnecting the GitHub App name the account's login, which is the person's own when it is a personal one, and stay as written: the trail is append-only (I-9, D-256). That old GitHub login, `{ account }`, is an accepted residue of an erased account (owner, 2026-11-05) |
| `github_integrations` | Who connected GitHub; the sealed token, when GitHub first refused it, and the scopes it had when saved | A workspace's GitHub access (D-23) | Until disconnected |
| `github_repo_feeds` | Who connected a feed; its repository | Repository feeds (D-134) | Until removed |
| `outgoing_webhooks` | Channel destination URL, encrypted signing key, event choices and creator | Deliver channel events externally (D-312) | Until revoked, then with channel; configuration exported without URL/key; creator anonymised on erasure |
| `webhook_deliveries` | Short-lived event payload with message content and sender id, attempt state | Durable webhook delivery and retry (D-312) | Pending at most 24 hours, terminal evidence seven days; source tombstone/erasure removes payload and attempts; excluded from exports |
| `webhook_delivery_attempts` | Time, duration, status and fixed failure category; no response body | Diagnose delivery failures (D-312) | With delivery; excluded from exports |
| `incoming_webhooks` | Who made a channel's incoming webhook, its name, and when it last posted; the SHA-256 of its secret, never the secret | Posting to a channel from CI and monitoring (D-245) | Until revoked; with the channel; who made it is named as the anonymised person after their erasure (D-139 §5). Never exported. What it posted is a message, kept as messages are |
| `github_user_authorizations` | The person, by id; their GitHub login and id; their sealed App access and refresh tokens, never in the clear | Letting Purlay write to GitHub as that person, only when they chose to (D-246) | Until the person stops it, GitHub says they revoked the App, or the account is erased, which deletes the row (the core's erasure, `modules/github/erasure.ts`, in its transaction, since erasure keeps the `users` row and its cascading key never fires; D-461); never exported. Once the erasure has committed, GitHub is asked, as the App, to revoke the person's authorization (`DELETE /applications/{client_id}/grant`, with the access token as GitHub's documentation has it), best effort and bounded by the call's ten-second deadline: a GitHub that refuses, fails or does not answer changes nothing about the erasure and is only logged as a warning, without the token, and is not retried. An access token lasts eight hours: when GitHub refuses the sealed one (a `401`, or the `422` its documentation gives for a token it will not revoke), the sealed refresh token (six months) is spent for a new access token and the grant is revoked with that, so the refresh token does not stay valid; GitHub's revoke call takes no refresh token, so it goes with the grant. An outage, a limit or a timeout on the first call is not retried through a refresh. A refresh GitHub refuses, or no refresh token kept, is a warning with GitHub's reason and never a token; the erasure is unchanged (#1000) |
| `github_app_installations` | Who connected a workspace's installation of the GitHub App, by id; the GitHub account's login and kind; when it was connected and whether GitHub suspended it | The workspace's reach into its repositories through the App (D-246) | Until disconnected, by an owner or by GitHub's word that it was removed. The login is theirs when the App is installed on their personal account, and the erasure of whoever connected it replaces it with their anonymised name (`deleted-user-…`); an organisation's login stays (D-256) |
| `github_app_handshakes` | The person, by id; the SHA-256 of the state of a trip to GitHub, never the state; for an authorization, its PKCE verifier sealed; where to come back to | Bringing a trip to GitHub back to the person who made it (D-246) | Ten minutes, and spent on return; swept |
| `github_app_deliveries` | None: a delivery's id and its body's digest (D-246) | Telling a repeated delivery to the GitHub App from a new one | `GITHUB_DELIVERIES_KEPT_DAYS` |
| `github_links` | Who made or linked it, by id; the repository, number, title and state of an issue or pull request a thread points at — a title is the person's own, edited before it was sent | Showing a thread's GitHub work (D-246) | With its root; in a workspace export, never a person's own |
| `github_operations` | The person, by id; the request id; a digest of what was asked, never the words; the repository and the marker line; how it ended | Making an issue once, and finding it again when GitHub's answer was lost (D-246 §4) | Thirty days after its last change (`sweep:github-deliveries`); never exported |
| `github_deliveries` | None: a delivery's id and its body's digest (D-231) | Telling a repeated webhook from a new one (D-134 §5) | `GITHUB_DELIVERIES_KEPT_DAYS` (`sweep:github-deliveries`) |
| `link_previews` | A GitHub item's title and state, and its author's login and avatar address, per workspace | Unfurls (D-23) | Until each expires (`sweep:link-previews`) |
| `workspace_exports` | Who asked for an export, the retained native source session ID (D-310); the archive in the object store | An owner's export (D-140) | The archive until it is downloaded or `EXPORT_KEPT_HOURS` pass (`sweep:exports`); the row as the record that it was made |
| `personal_exports` | Who asked for an export of their own data, when and the retained native source session ID (D-310); the archive in the object store, which holds their account, settings, the messages they wrote and the files they sent | A person's right of access and portability (D-241) | The archive until it is downloaded, `EXPORT_KEPT_HOURS` pass, or the account is erased, then taken by `sweep:exports` within the hour; the row, ids and times only, as the record that it was made |
| `object_deletions` | None: storage keys waiting to be deleted | Files whose rows are gone, until the store lets them go (D-141) | Until the store deletes the object |
| `outbox` | None: ids and a short label of what changed, never a name; an id inside a payload names the anonymised account after an erasure (D-256) | A fact one module tells another, one row for each module that consumes it, written in the publisher's transaction and delivered by the consumer in its own (D-288) | `sweep:outbox` (hourly, every process) takes delivered and skipped rows a day after they ended, dead or discarded ones after OUTBOX_DEAD_KEPT_DAYS (180 unless set) and one never delivered when it expires (D-288); a deleted workspace's rows go with its purge; a server administrator reads a row through `/api/server/outbox`, the payload only on the one-row read, which the server's trail records, and an administrator may requeue a row or discard it, kept with its reason on the trail (D-288 §12); never exported |
| `outbox_ledger` | The fact's id, the consumer and the producer, the type and when it was delivered; never a payload | Letting an operator prove a delivery after the outbox's row is swept, where `OUTBOX_LEDGER_DAYS` is set (D-335) | `OUTBOX_LEDGER_DAYS` days, then `sweep:outbox` takes it; names no person; in no export |
| `outbox_expired` | A consumer, a fact type and how many of those facts expired undelivered | The counter `purlay_outbox_expired_total`, which the sweep's own process cannot keep (D-353) | Always one row per consumer and fact type; names no person or workspace; in no export |
| `job_runs` | None | When each scheduled job last ran (D-30) | Always one row per job |
| `server_audit_log` | Who changed which of the server's own settings, and when: the administrator's id and the session, never a value; for a suspension, also whose account (D-233); for a deleted workspace's erasure, which workspace (D-242); a person's request for and download of their own data, by their id (D-241); an administrator's request to download the audit metadata (D-278) | Administration → Server (D-26, D-179 §4.8) | Append-only; the actor and the account stay, naming the anonymised account if that account is erased (erasure soft-deletes the row, so the keys' `SET NULL` never fires; D-256). Excluded from personal/workspace exports; server administrators can download filtered metadata without session ids, setting values or secrets (D-278) |
| `server_operational_status` | No person: test time, relay acceptance, safe reason and public host only | Saved-configuration testing (D-278) | One bounded row for the life of the instance; not exported |
| `server_settings` | None of a person: who may sign up, the sign-in policy (D-239), how long a session lives (D-244), the GitHub app's id and its sealed secret, the GitHub App issues are written through — its id, slug and client id, and its client secret, private key and webhook secret sealed (D-246), the mail relay's sealed address (its password in it) and sender, and the GitHub logins listed as workspace creators (D-155) | The server's own settings, changed in the browser (D-179 §6) | One row for the life of the instance. Never exported; the secrets are never shown, only whether they are set. A listed login is a GitHub account's public name, removed by changing the setting — erasure does not reach it, as it does not reach the instance's configuration |
| `setup_state` | None of a person: digests of the setup's one-time code and of the claim's token, never either one; the id of the browser that claimed setup; the administrator the setup made, by id; the wrong-code count and lock; the step reached; when a GitHub app and a relay were saved after a try that worked | Setting the server up in the browser (D-179 §4) | One row for the life of the instance. Never exported; the code and the token themselves are never stored — the code is shown only in the log of the start that issued it |
| `admin_email_verification` | The setup administrator, by id, and the address the link was mailed to; the SHA-256 of the one link that verifies it, never the token; when it was issued | Verifying the administrator's address with a link of the wizard's own, not a magic link (D-179 §4.3) | At most one row, for at most a day: deleted when the link is followed or replaced, when it is tried past its day, by `sweep:email-sign-ins` once the day is over, and on erasure. Never exported |
| `invitation_passports` | The SHA-256 of a cookie, or of a lower-cased address — never the cookie, never the address; which invitation link it was made from; when it expires and when it was spent | Letting a newcomer make an account on an invite-only server by an invitation link (D-179 §5) | An hour, once: swept a day past its expiry or its use, and an address's rows deleted on that person's erasure by the digest of the address read before the tombstone. Never exported |
| `missed_mail_letters` | The person, by id; when each letter about what they missed was sent; the SHA-256 of the link in it that stops them, never the link | At most one letter an hour, and a stop link that needs no sign-in (D-240) | Thirty days, while the link opens, then deleted by `mail:missed`; a person's rows on their erasure. Never exported. The letter itself — names and short excerpts of what the person could read — leaves the instance through the operator's mail relay, only to a person who turned it on |
| `missed_mail_claims` | The letter id, at most 200 notification ids and a five-minute lease; a null lease marks a released attempt | Recover missed-mail work after a process restart without replaying legacy letters or disabling an earlier stop link (D-302) | Pending until settled or recovered; released markers follow the letter's thirty-day retention. Cascades on letter deletion and personal erasure. Never exported; no message body or raw token |
| `inbox_entries` | The person told and the person who acted, by id; the module and kind of notice; what it is about, by type and id; a few short parameters (a title, never a body); when it was made and read | The Updates section of a person's inbox, the badge and a push: what a module wants them to know, such as an assignment (D-286) | Thirty days after it was read and 180 after it was made (`sweep:inbox`); a person's rows deleted on their erasure; in their own export, never a workspace's |
| `workspace_modules` | The workspace, by id; the module's id; whether the operator granted or withheld it, until when, a label for who wrote it, and the administrator's id | Deciding which modules one workspace may use, on a server that sells them as packages (D-289) | Kept until the operator changes it; the administrator's id stays naming the anonymised account on their erasure; emptied by a workspace's purge. Never exported: it is the server's record, not the workspace's content |
| `workspace_quotas` | The workspace, by id; a kind of limit, its number, the operator's sentence for it and when it changed | Letting an operator move a limit for one workspace (deliveries queued a minute, work items held), D-334 | Until the operator clears it or the workspace is purged; names no person, so an erasure leaves it; in no export |
| `suspended_modules` | The module's id, the operator's reason in their own words, a label for who wrote it, the administrator's id and when | Stopping a module for every workspace without a restart (D-296) | Until the administrator resumes it; the trail keeps who stopped it and why |
| `native_authorizations` | The person, by id; the digest of a one-time code, never the code; its PKCE challenge; creation, expiry, consumption and wrong-guess counts; retained original authentication source; for company grants, retained workspace and browser-session origins | Handing a signed-in person's session to the native application while retaining its company boundary (D-191, D-309) | Two minutes, once: swept a day past its expiry, and a person's rows deleted on their erasure. Never exported |

Server admission state and whether the account requires email verification are account metadata, included in the person's own export but omitted from workspace exports (D-278). Erasure clears both on the tombstone. Pending/denied accounts get no workspace metadata through a session; administrators see status, not content. The operator's backup evidence files hold only times, digests, byte counts and scope, outside the database; no archive path, credential or recipient.

---

Shared catalogue (D-306): `message_shared_links` is a rebuildable copy of rendered message URLs and
plain labels, scoped by both source channel and workspace. Source tombstones/content erasure remove
it, hard deletion cascades, and normal source author anonymisation applies. It has no separate
retention period. Workspace/personal exports omit this projection, pending-source jobs and internal historical cursor; ordinary scoped message content carries the links. Indexing
makes no network request to a link's target.

## 3. Retention runbook

While the server's administrator has a workspace suspended, and for seven days after the lift, nothing in it is removed by
age: its history past the window, its trash, its scheduled messages that failed or were sent, what an ended guest left, its
reports and its notices (D-569). Uploads nobody sent still go after a day (`sweep:orphans`), and logs of calls and exports
go on by their own ages.

1. **Who sets it:** an owner of the workspace, in the workspace menu, "Keep history…" — forever, or a
   window of whole days within D-139 §4's bounds. Shortening it says, before it is saved, what will be
   deleted; the trail records who chose it (`retention.changed`).
2. **What happens:** each night `purge:retention` deletes, in every workspace with a window, the
   messages older than it, and what hangs from them — versions, mentions, reactions, pins,
   notifications, files and their bytes. A thread whose replies are younger keeps an empty row for its
   root until its last reply goes (D-139 §1). The bytes of a file the store refuses to delete wait for
   `sweep:deletions`, hourly, until it accepts (D-141).
   **A channel may keep longer, never shorter** (D-225): an owner sets, in the channel's details, a
   window longer than the workspace's or forever; the purge keeps the longer of the two, and the
   workspace's own card says how many channels keep longer. A request to delete everything past the
   workspace's window therefore means setting those channels back to *As long as the workspace* first
   (`channel.retention_changed` on the trail).
3. **How to see it was done:** the workspace's audit log has one `retention.purged` line per run, with
   what was removed. `jobs:status` (`CONFIG.md`, "Production deployment") says when the purge last
   succeeded and fails loudly when it is overdue; a run that left files behind fails too.
4. **What it does not reach:** the audit log, workspaces, members, channels and incidents are kept
   (§2). Backups keep what they held until they are rotated out (§4).

## 4. Erasure runbook

1. **A person erases their own account** in their account menu, typing their username; it needs a
   recent sign-in (D-139 §5). Their profile, email, GitHub link, sessions,
   devices, sign-in links, saved messages and notifications go, and an export of their own data
   can no longer be downloaded, its archive swept within the hour (D-241); what they wrote stays, shown as a
   "deleted user". The last live owner of a workspace with other live members must hand it over
   first (D-139 §6).
2. **What they wrote is erased by the operator**, per workspace or in all of them:
   `bun run erase:content <user> --workspace <slug>` or `--all` (D-139 §7). Each message becomes a
   tombstone; their files go with their bytes. One `content.erased` line per workspace. A message another
   transaction is holding is reported, not passed over: the command exits 1 and is run again.
3. **Somebody who cannot sign in** cannot erase their account themselves, and there is no operator
   command for it yet (D-139 §5 left it to a separate issue). Erase their content (step 2), and remove
   their membership from each workspace; their account row keeps their profile until they can sign in
   and erase it.
4. **Backups.** An erasure does not reach a backup already taken: `scripts/backup.sh` copies the
   database and the bucket, so erased messages and files stay in each backup until your rotation
   removes it (the example cron is in `CONFIG.md`, "Production deployment"). With point-in-time recovery
   on (`WAL_ARCHIVE=on`, `CONFIG.md`) the archive of the database's log holds them too, until the base
   backups that need it are rotated out and `scripts/prune-wal.sh` has run; a bucket with versioning
   keeps an erased file's versions until its lifecycle rule expires them. A restore before then
   brings them back, and must be followed by the same erasure again. Say how long in your own records.
5. **A copy for the person** before erasing, or on request: **the person exports their own data**
   from Sessions & account (D-241) — their account, memberships and settings, everything they wrote
   that stands, in every workspace, their reactions and saved items and the files they sent, one
   archive downloaded once, each request and download on the server's trail
   (`account.export_requested`, `account.export_downloaded`). Somebody who cannot sign in — a
   suspended account among them — cannot; for them, an owner's export of the workspace (D-140), or the
   operator's `bun run export:workspace <slug> <directory>`, which also carries members' addresses.
6. **A whole workspace** is deleted by one of its owners, in Settings → General, typing its name
   (D-242); the dialog offers its export first. It is gone for everybody at once, and any owner can
   keep it for `WORKSPACE_DELETION_GRACE_DAYS` (seven days). Then `purge:workspaces`, nightly, erases
   every message, file, upload, export, channel, membership, invitation, integration and saved search
   in it, in batches, and writes one `server.workspace_purged` line on the server's trail; a run cut off
   is finished by the next, and a file the store refuses waits for `sweep:deletions` (D-141), failing the
   run until then. What is kept is the workspace's row with its name and slug, and both trails — the
   workspace's `audit_log` names who asked (`workspace.deletion_requested`). Its people keep their
   accounts. A workspace's content erased on a request outside the product is the same: an owner asks,
   or, with none able to, the operator sets `workspaces.deleted_at` a week back and runs
   `bun run job purge:workspaces`. Backups keep it until rotated out (step 4).

---

## 5. Writing a migration for a table that has rows

A migration runs on every instance, on the data that instance holds, and the one on a busy server finds a
table millions of rows long. Two shipped files learned it from the scale benchmark: `0058` updated every
`messages` row in one statement (85 s on 1.3M rows) and `0060` added seven columns and seven `CHECK`s whose
validation scanned the table under `ACCESS EXCLUSIVE` (about a second per 1.3M rows, with every reader and
writer queued behind it). A shipped migration is not edited (D-86), so the rule is for the next one.

**The rule** (`migration-safety.test.ts`). A migration after the last one that existed when the rule was made
(`LAST_GRANDFATHERED` there) fails the test when it holds, for a table that grows, any of:

| Statement | Why it hurts | Instead |
|---|---|---|
| `UPDATE` or `DELETE` with no `LIMIT` | one transaction writes every row, holds their locks and the WAL until the end | batches of a few thousand rows, each its own transaction, until none is left (below) |
| `ADD CONSTRAINT … CHECK` or `FOREIGN KEY`, or `ADD COLUMN … CHECK` / `REFERENCES`, without `NOT VALID` | the table is read in full while the lock that stops writers is held | `ADD CONSTRAINT … NOT VALID`, then `VALIDATE CONSTRAINT` as its own statement |
| `CREATE INDEX` without `CONCURRENTLY`, or `CONCURRENTLY` inside the migrator's transaction | the plain build blocks writes for as long as it takes; `CONCURRENTLY` is refused in a transaction | `-- purlay: no-transaction` at the head of the file and `CREATE INDEX CONCURRENTLY` |
| `ALTER COLUMN … TYPE` | rewrites the table and every index under `ACCESS EXCLUSIVE` | add a new column, backfill it in batches, switch the readers and writers, drop the old column in a later migration |

**Which tables grow** is not a list kept here: it is `TABLE_LIFECYCLE`. A table whose rows a schedule sweeps
(`swept`), and a table that is one row for the life of the instance, are exempt; every other table is covered,
and a table a module adds is covered as soon as it has its lifecycle decision. A file that creates the table
itself is exempt, since nothing is in it yet.

**The recipe**, from `0058` and `0010`, for a table that has rows:

1. Put `-- purlay: no-transaction` on the first line, so the migrator runs the file one statement at a time
   (`migrator.ts`), and `SET lock_timeout = '10s';` first, so a statement that cannot get its lock fails instead
   of queueing every writer behind it. The file must be safe to run again: write each step with `IF [NOT] EXISTS`
   or as a statement that finds nothing left to do.
2. **A column**: `ADD COLUMN x … ` with no `NOT NULL` and a constant default is brief (a constant default does
   not rewrite the table). A `NOT NULL` that the backfill must satisfy is added last, by way of a validated check (step 4).
3. **A backfill or a delete, in batches.** Each batch takes a bounded set by key and the statement runs until it
   changes no row. In a file that is outside the transaction, a `DO` block may commit between batches:

   ```sql
   DO $$
   DECLARE changed INTEGER;
   BEGIN
     LOOP
       UPDATE messages SET changed_at = created_at
        WHERE id IN (SELECT id FROM messages WHERE changed_at IS NULL LIMIT 5000);
       GET DIAGNOSTICS changed = ROW_COUNT;
       EXIT WHEN changed = 0;
       COMMIT;
     END LOOP;
   END $$;
   ```

   Index the column the batch selects by first (`CREATE INDEX CONCURRENTLY … WHERE changed_at IS NULL`), or each
   batch scans the table again.
4. **A constraint**: `ALTER TABLE t ADD CONSTRAINT c CHECK (…) NOT VALID;` takes the lock for an instant and
   checks only new writes; `ALTER TABLE t VALIDATE CONSTRAINT c;` then reads the table holding a lock that lets
   writers through. For `NOT NULL`: `ADD CONSTRAINT … CHECK (x IS NOT NULL) NOT VALID`, `VALIDATE`, `SET NOT NULL`
   (it uses the validated check and does not scan), `DROP CONSTRAINT`. `0058` ends this way.
5. **An index**: `CREATE INDEX CONCURRENTLY`, preceded by `DROP INDEX CONCURRENTLY IF EXISTS` of the same name:
   a build that was cut off leaves an invalid index of that name behind, and `IF NOT EXISTS` would keep it.

**What the test cannot see**, so the author checks it: a table named in a variable or `format()` inside a `DO`
block; a `LIMIT` in a loop that does not run to the end (any `LIMIT` in the statement counts as a batch);
`SET NOT NULL`, `ADD UNIQUE` and `ADD PRIMARY KEY`, which scan or build an index too; and how many rows the
table holds on a real instance. The benchmark that found `0058` and `0060` (the scale run on 1.3M messages) is the
measurement. Run a migration that touches a growing table against it, or against a copy at that size, before the
pull request says it is safe.

**A constraint the old code would break needs the old instances drained first.** `projects/0017` ranks every item of a
project, then adds `work_items_rank_in_project` `NOT VALID` and validates it: a project item made without a rank is refused
by that check (`23514`) or makes `VALIDATE` fail. An instance that still runs the image from before `0017` inserts exactly
such items, so a rolling deploy stops the old instances, or drains them, before the migration runs; a deploy that runs old
and new side by side is not supported for this release. The same holds for any later migration that adds a check the
previous release's writes would fail.

**When the table is small or empty on every instance** (a table a module creates in the same release, or
one that holds a handful of rows by decision), the file says so, with a reason, instead of following the recipe:

```sql
-- purlay: large-table-ok: the table is created in this release, and nothing writes to it before it ships
```

The reason is at least twenty characters and is read by the test. The marker on a file with nothing to excuse
fails the test, so it does not outlive the change that needed it. The shipped files that break the rule are in the
test's `GRANDFATHERED`, each with why, capped, and it only shrinks; a file after the baseline cannot join it. A
file after the baseline that kept the rule when it shipped, and breaks it only because its table's lifecycle changed
later (a `swept` table that now lives as long as its parent), is never edited to take the marker: its reason goes in
the test's `SHIPPED_BEFORE_A_LIFECYCLE_CHANGE`, by name, which also only shrinks (`projects/0020` and `0021`, since
`projects/0022` ended the sweep of `project_events`).
