# Purlay — Interaction Specification (`UX.md`)

> Authority: `PRD.md` owns *what* ships. This file owns *how it behaves* — layout, states,
> keyboard model, and the interaction rules for the resolvable thread.
>
> **Why this document exists:** Purlay's differentiator is not a feature, it is a behaviour.
> "Threads resolve" is three sentences in the PRD and an entire interaction model in
> practice. Building Phase 0's UI without settling this risks building a shape Phase 1 has to
> undo.

---

## 1. Principles

1. **The feed is the product.** The conversation happens in one column, and a thread opens
   *beside* it, in a panel on the right, never in a modal that hides the conversation behind it
   (D-122). What keeps a thread from becoming a footnote is that its root stays in the feed with its
   live status — open or resolved — and the open questions are one click away.
2. **Density over comfort.** This is a tool for people who read a lot of text quickly. The
   density is in what is shown — one column, no chrome, nothing decorative — not in how tightly it
   is set: prose gets a readable line, and the screen gets nothing else; a control is 32px tall, a
   comfortable target for the pointer (D-110, D-151).
3. **Keyboard first, mouse optional.** Every action reachable by mouse has a key. The command
   palette is the primary navigation surface, not a power-user extra.
4. **Never move content under the reader.** Late-arriving content, an opening thread and
   resolving images must not shift what someone is currently reading. (§6)
5. **State is always visible.** Sending, failed, unread, resolved, offline — each has a
   distinct, non-decorative visual. A message whose delivery state is ambiguous is a bug.

---

## 2. Layout

One fixed shell, flat: a rail and a sidebar in one tone that follows the theme — two cool blue tones in the light theme — the rail the deeper, the sidebar the lighter, every other grey one neutral family on even lightness steps (D-343, the navigation's tint restored by D-361), the dark navy in the dark (D-180, which changes D-118), the dark theme layered dark greys with the navigation a step deeper than the conversation (D-206), and the indigo family as a theme of its own, Midnight (D-183, D-184) — the channel on the window's ground, and an
optional members column. No resizable panes in Phase 1 — a saved layout is one more state to sync
for no benefit at this size; what the person arranges about the sidebar is what it shows, not where things sit (D-195). Regions are separated by tone and one hairline, not by boxes (D-110).

```
 ┌────┬──────────────────┬────────────────────────────────────────────────┬─────────┐
 │ ▢  │ AE Acme Eng…   ⌄ │ # api  Backend API…     (Feed)(Questions 3) ⍟ │         │
 │ ▤  │ ⌕ Search… ⌘K     │────────────────────────────────────────────────│ members │
 │ ── │ ? Open questions3│ Today ──────────────────────────────           │ (opt.)  │
 │ ✉3 │ ⇪ Shared         │ (SC) Sarah Chen  09:14                         │         │
 │ ⌕  │ ✎ Drafts         │      Here's the updated session hook…          │  200px  │
 │ @  │ Channels         │      ┌ ts · 14 lines ──────────── Copy ┐       │         │
 │ ★  │  # api           │      └─────────────────────────────────┘       │         │
 │    │  # deploys    2  │ ┌──────────────────────────────────────┐       │         │
 │(DÖ)│ People           │ └────────────────────────────────── ➤ ┘       │         │
 └────┴──────────────────┴────────────────────────────────────────────────┴─────────┘
```

- **Rail (72px)** — not the workspace's door, which heads the sidebar beside it (D-206); the workspace's mark heads it
  as a picture, and the page painted before JavaScript already holds its square (D-427). As the approved Projects design draws it
  (`docs/specs/2026-11-30-projects-approved-design.md`; the owner, 2026-12-01): the product doors, **Chat** and **Projects**
  (each where the server runs it); a hairline; then **the open product's places, and no other's** (D-438). On a chat screen,
  and on a core screen (Settings, Updates), chat's four, as v0.14.0 drew them: the **inbox**, with how many wait — the
  channels' unread mentions added up, the same fact as their badges (D-106), and the updates a module wrote (D-286) waiting
  unread, 99+ past that; in Deep Work it draws no count, as the badges draw none (D-15). **Search**. **Mentions**, the inbox
  on its mentions (`?category=mentions`), current only there. And **saved** — the
  messages you kept to come back to, in three tabs, In progress, Archived and Completed — on the
  line above the list, as the inbox's kinds are (D-489) — each moved or let go from its row (D-128), and a fourth, **Reminders**, with its
  count, where the server reminds (D-315). Chat's other pages are rows at the top of chat's sidebar, in the shape of All
  unreads beside them, so none is lost: **Open questions** (a neutral count: they are the team's, not a summons),
  **Shared**, and **Drafts and sent** (D-215): what the person started and has not sent, on this device, each opening its
  composer, deleted with Undo, what they sent, newest first, and what is **scheduled** to be sent later (D-316). A tab
  carries a count only when it lists what is *waiting for a moment* — Reminders and Scheduled — and not for what is kept or
  done (Drafts, Sent, Saved's In progress, Archived and Completed): a count there would be a number to keep at zero. On a
  Projects screen, Projects' own in their place: **Overview**, **My work**, **No project** and **Fikirler** with their counts
  (a small neutral chip at the place's corner, ringed in the rail's colour, said as what it counts, none at 0 or while unknown;
  Fikirler's is drawn for owners and admins alone, and the place not at all for a guest) and
  **Search**, which opens the command palette (⌘K), which finds work too; nothing of chat's, whose door is the way back
  (D-437, D-438, D-451). The door of the module whose screen is open carries the tint, which slides to the next door when the module
  changes; the places themselves change with no motion, as in v0.14.0. Every
  entry is a route or a menu that exists without the rail; it adds no destination. Where chat does not run, the core's
  **Updates** follows the places, and a core screen draws no product's places above it, as v0.14.0 did. Each place is its own Tab stop. At its foot the person's face opens the
  account menu, which holds **Settings** (D-146) with its shortcut, the theme and signing out; the rail has no gear of its
  own. Its first place sits in the same top band as the sidebar's workspace row and the screen's header (D-317).
- **Sidebar (264px)** — a band as tall as the header, ending on the same line (D-317), holds the workspace's row (D-209): one line, a control tall, of its mark, its name and a chevron, your role and how many
  are in it heading the menu it opens (D-347) — the one door to the **workspace menu** (the workspaces to switch to, as
  radios with their marks, the current one checked, **Create workspace…**, **Copy workspace link**, **Mark all
  channels read** with its key, `Shift+Esc` (D-238), and for an owner or an admin **Invite people…** and
  **Workspace settings**, D-146), and beside it **Sidebar options** — how the person arranges the column (D-195, below) — the jump
  field (the palette's door, `⌘K`), **All unreads** while a channel waits (D-216: each unread, unmuted channel's
  oldest unread root messages, 20 at a time, **Mark read** reading only displayed roots; waiting threads
  show their root context and a link to the first unread reply, with separate **More unread threads** pagination,
  D-282. Opening this view reads nothing; failed refreshes preserve a retry and never claim everything was read), **Followed conversations** (D-290: authored, answered or explicitly followed roots, All/Unread in the address, a source and preview, unread reply navigation and Unfollow; failed actions recover and a removed row moves keyboard focus to the next row or heading), the **starred** channels — a section of their own above the
  rest, by name, there only once one is starred, from **Star this channel** in a channel's header
  (D-132) — the channels, by name so that a new message never moves a row (D-160), under a heading that carries **Browse channels** and, but for a guest, **New channel**, always
shown in the section's quiet tone with a tooltip each, never revealed only under a pointer — the **conversations** — groups of up to ten
  people, each named by its people, and **New message** (`+`), which picks people ("To: …") and
  starts the conversation of exactly them (D-127; the people are listed by name, and its search field
  keeps the focus over them: Enter chooses the first match and empties it, the arrows walk the list) —
  each drawn with the faces of its first two people, the second overlapping the first, and "+N"
  for the rest, in the height of any row (D-167) —
  then the people — everyone but yourself — and your own row at the foot — your avatar with your own dot or ring, the name over the
  handle, and the up-and-down chevron — which opens the **account menu** (D-124, D-146, D-207): who
  you are, as a card; **Deep Work ▸**, a submenu of whiles — 30 minutes, an hour, two hours or until
  tomorrow — or, while it is on, until when, the minutes left and its end, in the menu itself; **Set yourself as away** ("Uzakta görün"),
  which reads **Set yourself as active** ("Etkin görün") while it is on and keeps the person away on every device until they turn it
  off — the card's own ring or dot follows it on every page of theirs (D-257); **Theme ▸** and **Language ▸**, each a short list of radio choices with the one in use checked, applied as it is chosen and kept per device, as in Settings → Preferences (D-331); **Settings** (`Cmd/Ctrl+,`); the shortcut reference;
  and **Sign out**. Unread channels are bold, and one set to tell nothing carries a struck-through bell after its name, said as *muted* (D-107);
  unread **mentions** carry a count badge. Nothing else gets a badge but the server console's *Users* entry, which counts
  the accounts that wait for approval (D-560); a channel with an incident open
  carries its severity after the name, **SEV1** to **SEV4** — a state, not a count — said with its status
  to a screen reader (D-137). A person has an avatar, and a
  dot in its corner while they have Purlay open (D-136), said as "online" beside the name to a screen
  reader. A person who has not used Purlay for five minutes, or who chose to appear away, has instead a
  hollow ring of the same size in the muted ink — a transparent middle, a thin border — said as "away"
  ("uzakta"); it never says since when, or whether it was chosen (D-257). Offline and not known are the same: no dot — a presence that failed to load draws nothing,
  never a team gone offline.
- **A module's sidebar** (left menu v1, D-376, D-379) — a module that declares its sidebar (Projects) is drawn by the shell
  at one level, the workspace's: the projects in use (a fold, `+` New project) and the archived ones (folded, with their
  count). Its pages, Overview, My work, No project and Fikirler, are the rail's places on a Projects screen (D-437, D-438, D-451), so exactly one place is
  the current page. A project's row is a link to its screen; while that project is open (its List
  or Board, with or without an item open in the panel) its row is the **current place**, as a page is on its own screen. A
  project's views are the screen's own: the bar above its tasks (the views-v1 spec), not the sidebar's; a page appears in
  the release that builds it, never as "soon". The list is **one Tab stop**: ↑ ↓ walk, Home and End jump, → unfolds and ←
  folds a section; no type-ahead. **Hide sidebar** (⌘\ or Ctrl \, remembered on the device) leaves the rail; the open
  module's door or the key brings it back. A module switch, a fold, the hiding and the page a choice opens move on
  `transform` and `opacity` alone, interruptible; the phone's drawer slides in with its scrim fading in, and both leave the
  same way. **Under reduced motion** each of these is a plain 100 ms fade (`duration-calm`, the one length reduced motion
  keeps, D-376): what arrives fades in at its place, what leaves fades out there, nothing slides, and the page itself is
  drawn at its new place at once. The current place is chat's tint (`nav-selected`) with a semibold label, in every module:
  the rail and the sidebar are one navigation family whichever product is open (D-437); the left menu v1 prototype draws the
  label at medium weight, and the product differs from it on purpose.
- **A project's views bar** (views v1, plan G1.V, D-377, D-379, D-389, D-398, D-406) — one row of tabs under the project's head, above its
  tasks, at every width: the standard views (List, Board, Timeline, Calendar; Workload becomes a tab the day its stage
  ships, never before), a hairline, the project's **shared** views in its lead's order, then the person's own (**personal** by
  default). Each tab is a link (`?view=list|board|<saved id>`; with none, the person's default, then the project's, then
  List); the current one is the page, its glyph in the accent and an accent line under it, with a chevron that opens its
  menu under the tab (D-388; whose view it is; Rename F2, Duplicate, Copy link, Set as my default, Set as project default for the lead or an
  admin, Share with the project or Make personal for its maker, Move left/right, Delete with Undo in the toast, about twelve seconds (to a member, Rename,
  Delete, Move and Set as project default they may not use stay in the menu, disabled, each saying who may, D-389); another change to the project's views in that
  time, or signing out, sends the delete first and ends the Undo). What does
  not fit goes to **N more**, labels first: the Modified cluster tightens, saved views leave from the end, then standard
  views not current show their glyph alone; the current view never leaves and no tab is cut. **+ View** (its plus and
  its word) opens a menu of the view types: List, Board, Timeline and Calendar make a personal view at once ("My board"), opened in
  rename, its toast offering Share; New view… opens the form
  (a name, a type, who sees it, whether it starts from what is on screen). While a project has only its standard views, a
  line under the bar says how to make one's own; otherwise a once-only hint stands beside + View the first time a view is
  changed. The Board has Group (its
  columns by status, or by assignee: oneself first, then by name, a former member, Nobody last; a card carried to a
  person's column is given to them; or by priority: Urgent, High, Medium, Low, No priority last, a card carried to a
  column taking its priority) and Sort, both kept by a saved Board view. A change of
  filter, grouping or sort is the person's own until saved: a dot on the tab and **Modified · Reset · Save view** (Save as
  new view… where the person may not change the view, or where the view keeps options this version cannot show, which
  a line under the bar says as it opens and Modified's tip once it is changed, D-431, D-542), held in the address as what differs from the view (an empty value
  clears a clause the view has). A guest reads every view and keeps none of their own: no +, no Save, no default, Reset
  only. Saved views that fail to load say so with Retry beside the standard views, which keep working; a link to a view the
  person cannot open opens the default and says so once. The bar is **one Tab stop** (→ ← Home End, Enter or Space opens,
  Shift F10 or the ContextMenu key opens a view's menu). Choosing a view slides the line from where it is drawn and moves
  the content: the old view fades out a few pixels away (100 ms), the new one comes a little further from its tab's side (200 ms, 50 ms later; the distances are in `view-motion.ts`);
  transform and opacity only, interruptible; under reduced motion a 100 ms fade and the line jumps. On a phone the bar is a
  strip that scrolls sideways, its edge fading while more waits, the current tab in its middle, and Modified · Reset · Save
  view take a line of their own under the controls; the phone's bar title is the section, "Projects".
- **A project's Timeline** (D-397, D-398, D-403, D-405, D-407, D-408, D-412) — the List's rows down an outline on the left, each item on its days under a sticky scale:
  a bar in its status's tone with its sub-items' progress as a thin line and done/total, a milestone for a due day alone, a
  hatched bar whose start is assumed from its estimate, an open bar fading out for a start alone; a stage spans its work.
  Weekends shaded, today a blue line, its label on the day line. Its own line under the toolbar holds Day · Week · Month · Quarter (Ctrl
  with the wheel, or a pinch, zooms around the pointer), Today, and the No dates tray's switch with its count. A bar's card
  shows under the pointer and for the focused row; the keys walk the rows as the List's tree does, T goes to today, + and −
  zoom. On a leaf item Left and Right move its bar a day, Shift a week, Alt only its due day (a row with children folds on
  the plain arrows and moves with Shift, Alt, Ctrl or ⌘), with Undo. A leaf's bar is dragged to other days with a mouse or pen (a
  stage's is not, a touch scrolls the grid), a day at a time; Escape puts it back. A bar of two days is made longer or shorter
  by its start or end edge (a grip under the pointer, a slip saying its days and how many; never shorter than a day, no edge
  on a milestone, an assumed start or an open end), and Ctrl or ⌘ with Left and Right moves its start alone, Shift a week. A blocker's arrow runs to what it blocks (finish to start, under the rows, lit for the item in focus); an item that
  starts on its blocker's last day or before has a dashed red arrow and says so after its bar, with the alert glyph. The Critical
  path switch rings the chain that decides the end, says "Critical" and the end day, and hatches the working days of slack after
  the other items; a loop of blockers leaves it unavailable, with the item named beside it. A phone draws no arrows and its list
  names the items that start early. Read only in 0.11's third step: a guest is told members change dates, a phone reads it as a
  chart or a list. On a phone the outline is wide enough for the key and the title; the Board's column wells start where the page's text does, their head and cards 8 inside (D-405, D-418).
- **A project's Calendar** (D-397, D-406) — a month of six weeks, or a week, of days; each item a chip on its due day, or across
  the days from its start to its due day while **Show spans** is on (the default), cut at each week's edge, in its status's
  tone, a late one with a red edge; a day with more than its week holds says "+n more", which opens the day's list. Today's
  number is the blue pill (the light blue with dark ink in the dark themes). Its own line under the toolbar holds Month | Week,
  Show spans and the No dates tray's switch; the head holds the month, its arrows and Today. Arrows move the chosen day, Page
  Up and Page Down the month, Enter opens the day's list (Alt with Left or Right moves an item there a day), N adds an item due
  on the day, T goes to today. A chip dragged to another day moves its days together, an item from No dates dropped on a day is
  due on it (or Shift + Enter); each is said with Undo once the server took it. A "+" on a day adds an item to the current stage
  with that due day. A guest reads it; on a phone it is a month to choose a day from and an agenda of the days with something
  due, under sticky day headers.
- **Sidebar options and folding** (D-195) — the column is the person's to arrange, by **what is shown**, never by how
  tightly (D-118 §6). Each section's heading is a button that folds it; a folded section keeps listed what is unread,
  what mentions the person, a channel with an incident open and the open row, so a fold never hides what is waiting or
  what is on fire. **Sidebar options** (a menu beside
  the workspace's name) holds: *Show* — everything or only what is unread (and the open row); *Sort channels* — by name
  (the default, a place stays put, D-160) or by what was written in them last; *Sections* — Conversations and People may
  be switched off (and are still drawn for the conversation the person is in, until they leave it), Channels may not; *Hide muted channels* — a muted channel goes unless it mentions the person, has an
  incident open or is the open one, and a starred channel stays (conversations and people are never left out for being
  muted); **Reset sidebar**, offered only while something is changed. The button is filled
  while anything is changed, and its name says *changed*. A list emptied by these says *Nothing unread.* or *Nothing to show
  with these options.* in the section's quiet tone, never as an error. Kept in the browser, per person and workspace; a
  browser that refuses storage still arranges the column while the page is open.
- **Personal channel groups (D-284).** Sidebar options offers New channel group; each heading offers
  Rename and Delete. A channel's row menu offers Move to group, with Channels as its default. The
  headings are the person's own across devices. A move removes the star; a star clears group
  placement, and unstarring returns to Channels. Deleting a heading confirms that only its
  arrangement is removed. Channels and membership remain. The same disclosure keeps unread,
  mentions, incidents and the current channel under a folded group; global display rules continue to
  apply. Group metadata loading or failure never hides a channel: unknown placement falls back to
  Channels, with Retry. Named groups survive Reset sidebar's existing local display reset. Dialogs
  retain entered names on failure, distinguish in-flight work and keep keyboard/focus behavior; the
  move dialog remains present while its channel changes section, and is dismissed if membership is
  revoked.
- **Browse channels** — the public channels the person has not joined, by name (D-160), each saying
  what it is before it is joined: its name, and on one quiet line how many people are in it (*12
  members*) and its topic, cut with an ellipsis; **Join** on the row joins and goes there. Past eight
  channels a **Find a channel** field narrows them by name and topic; it is empty each time the dialog
  opens (D-167). With none left to join it says so and offers **New channel**, which opens as this dialog closes, so
  what is typed at once is in its name, and gives the focus back to **Browse channels**; a channel made has the focus in its message box, on a phone too; a guest, who cannot make a channel, is told an admin can add them to others.
- **A row's context menu** (D-165) — a right click on a channel, a person's conversation or a group,
  Shift+F10 or the ContextMenu key on a focused row, or a finger held on it, opens what can be done to
  it without opening it, and only what applies and the person may do: **Mark as read** while it is
  unread (the feed, as reaching its bottom reads it — a reply waiting in a thread still waits, D-147);
  **Star** or **Unstar**, a channel's; the notification level's three choices; **Copy link**;
  **Channel details…**, or **Conversation details…** for a group; and **Leave channel…** for a channel,
  never a conversation, asked first in a dialog that says what it costs. Each is painted at once and put
  back with a toast when refused, as in the header. Escape gives focus back to the row.
- **Channel** — header, feed, composer, in that order, one column. The header names the channel and
  carries the two views as a segmented control: the feed, and **open questions** with the live count
  of *this channel's* — never the workspace's, which is the rail's and the sidebar's — opening the view
  narrowed to the channel (§4.4). In a channel it is always there, being the product's argument; a
  conversation (a direct message or a group) carries it only while it has open questions, since an
  empty view there is one more control. The name is cut with an ellipsis before anything is drawn
  over it, and the topic gives way before the name. The topic and the rule before it are drawn only where 96 px or more are left for its words. Where the header of a wide window is narrower than 720 px, the
  sidebar open or not, the topic goes and the panels' buttons and Add people move into the channel's menu, as on a phone,
  and the views stand just before the menu and the bell, the name taking the rest, the same on both screens (D-500). The channel's **name opens its
  details** (and so does the topic, for a pointer) — see *Channel details* below.
- **Feed** — the single column: the whole width beside the sidebar, its rows from the left edge as
  Slack's are, never centred with empty margins (D-175, D-177).
  Max width 1040px bounds only an empty state's sentence or a card drawn inside it.
- **Page head** — one for Chat's list pages (inbox, open questions, drafts and sent, followed, saved, search, shared, all
  unreads), the core's Updates and Projects' pages (`ui/page-head`, D-487): the name at 24 on 32 on the page itself, 32 from
  the left and 28 from the top, what the page lists on a line of its own under it, and what it can do on the right. No bar, no
  hairline and no glyph; the page is on `table-page`. **Open questions** is one of a channel's two views, so its name and the
  track stand on the line of the channel's header, laid out by the same classes, and the head holds still while the list
  scrolls: choosing a view moves its mark and nothing else. Below 900px the bar with the menu button says the name, and the
  page does not repeat it: Chat's head is that bar, with its actions in it; a Projects page's heading stays for a screen
  reader alone. A page has one `h1`, drawn once and read once (`page-head.e2e.ts`).
- **A list page's parts** (`ui/page-tabs`, D-489) — underlined tabs on one line under the head, as a project's views; what narrows
  a part is the filter at the line's right end. One stop of Tab, ← → Home End; a choice adds no step to go
  back over. On a phone the tabs, and a filter wider than the column, slide: no name is cut short, an edge with more past it
  fades over the last name in view, and the chosen one is brought into view (`page-tabs.e2e.ts`). Ideas' three views have the
  same tabs, but each is a link with an address of its own: a navigation, each a stop of Tab, a step to go back over, opened in
  a new tab of the browser as any link (#2456).
- **Member list** — collapsed by default. Presence is decoration, not information.
- **Thread panel (440px)** — on the right of the channel, only while a thread is open (§4, D-122).
  The feed keeps the rest of the width. Where that would leave it less than 360 px, with the sidebar shown a window under
  about 1130 px, the thread and every panel in its place lie over the conversation, as on a narrow window (D-122). Restricted guests can continue post-join replies beneath an earlier
  hidden root: a localized history boundary replaces that root's author, words, time and actions. Only readable
  replies contribute to the summary. Follow/read and permitted Reply remain; a deleted root offers no composer.
  Keyboard thread opening and return focus use the existing thread controls (D-300).
- **Files panel** — the same place, opened by the header's **Files** control (D-129): every file
  shared in the channel, newest first, each with who shared it, when and its size. An image shows its
  thumbnail and opens the image viewer, whose ←/→ step through the panel's images (D-159); any other
  file downloads; a file said in a thread opens that thread in the
  panel's place. One panel at a time: opening the files closes a thread, and a thread opening closes
  the files. Opening moves focus to the panel's heading; closing puts it back on the Files control.
- The header's **bell** is drawn by the channel's level — ringing for every message, plain for mentions and
  replies, struck through for nothing — so the level shows without opening its menu (D-107). Its menu also
  offers *Mute for…* — 15 minutes, 1 hour, 8 hours, 24 hours or until tomorrow morning — and while a mute for a while
  lasts the bell's name and the menu say until when, *Muted until 14:00*; it ends by itself (D-329).
- **The star** is beside a channel's name, where Slack and Linear keep it; on the right are the panels the
  header opens (Files, Pinned messages, the incident), then, set apart by a hairline, the bell and Add people.
- **On a narrow window** the Files and Pinned messages controls, the channel's star, its level (*Notifications: …*, one submenu with
  the spans of a mute in it) and Add people are one menu, **Channel menu**, so the channel's name keeps its room in the header. A
  channel that tells nothing has the struck-through bell beside its name there, not a button, saying what the bell would;
  a long name gives way to it (D-500).
- **A conversation with one other person** is headed by them: their name, which opens their
  **profile** in the same place — name, handle, title, status line, the time where they are and its
  zone — and, on a wide window, their local time and status beside the name (D-131). **Your profile…**
  in the account menu sets your own title, status and time zone, with this device's zone one press
  away; a field emptied is cleared. A status carries one emoji if you like, shown before its words, and
  **Clear after** — 30 minutes, 1 hour, 4 hours, today, this week (midnights on this device's clock) or
  don't clear; a line that clears says *Until 13:00* in the profile and is gone everywhere at that
  minute (D-330). Where people are picked, each says their title and local time.
- **Pins panel** — the same place again, opened by the header's **Pinned messages** control (D-130):
  the channel's pinned messages, newest pin first, each with who said it and when, its words, and who
  pinned it; a pinned reply opens its thread, and a member unpins from the row. **Pin** sits beside
  Save on a message for a member of the channel, painted at once and put back with Retry when
  refused; a pinned message says **Pinned** under its words, for everyone who can see it.
- **Incident** — a channel's, never a conversation's (D-137). While one is open a banner under the
  header says its severity, its status and since when, and opens the **Incident** panel in the same
  place, as does the header's **Incident** control (in the Channel menu on a narrow window). In it a
  member of the channel sets the severity and moves the status between **Investigating** and
  **Mitigating**, each painted at once and put back, said, when refused; **Resolve…** asks first, since
  a resolved incident is never reopened. Who is responding is listed with their avatars, first brought
  in first — **I'm responding**, **Bring someone in…** from the channel's members, and **Remove** —
  and the banner shows the first three; somebody who left the channel stays listed. The **runbook** is
  a link opened in a new tab, linked, changed and removed by a member; the **postmortem** is drawn as
  a message is, and **Write**/**Edit** opens it in place — saved from the version it was begun at, so
  somebody else's save in between is said, their words shown above the person's own, which are kept to
  save again. A draft outlives the panel closing for as long as the page is open. Then what happened, newest first, in words. With none open
  the panel says so, when the last was resolved, and declares one at a severity. Somebody who sees the
  channel without being in it reads all of it and is offered none of the controls.

- **Edited** under a message's words is a button (D-135): it opens the message's **Edit history** —
  what it says now, then each earlier version, newest first, with when it was replaced, older ones a
  page at a time. Its author has **Remove** on each version, asking in place first; the edit box says
  that what a message said before stays in its history, where it can be removed. A message with none
  says they were not kept, or were removed; one deleted while its history is open says so there.

- **The tab's title** — `<place> · <workspace> · Purlay`: `#channel`, the other person's name in a
  direct message, the screen's name, or a page of Settings as `Members · Settings`. While anything needs the person it starts with the same count
  as the mention badges, `(3) `, and with nothing at zero or in Deep Work (D-106). The tab's icon
  says the same with a dot, which a pinned tab still shows (D-148).
- **What reaches a person, by where Purlay is** (D-148). What *needs* them is one thing everywhere —
  what the mention badges count: a mention, a direct message, an answer in a thread they are part of,
  a channel set to every message. Never their own messages, and in Deep Work nothing interrupts.
  - **The tab in front of them:** the page says it — the badges, the inbox dot, the title. Nothing
    pops up and no device buzzes (D-143).
  - **The tab open but not in front** (another tab, another window): the title's count, a dot on the
    tab's icon, the installed app's badge; and, with notifications on for this device, a notice from
    the browser — the place and who, never the words — one per conversation, the next replacing the
    last, several at once as one. Clicking it brings the tab forward on the conversation or thread.
  - **The tab closed:** nothing, unless the server has push and the person turned notifications on
    for this device — then the same notice reaches the device (D-126). Without push, the inbox has it
    all when they come back.

**Below 900px** the rail and the sidebar become one overlay and the channel fills the window. It opens with focus on the
sidebar's first stop, the workspace's name (a screen that sends focus somewhere in it sends it there), with no tip open over
it; a screen reader hears what the column holds — chat's lists, or a module's own column (Projects') and the core's places.
Every control in it is a finger wide (the touch minimum): the account's smaller face sits in the middle of that button. Choosing a page, a
place, a project or a door closes it at once (D-379, D-438). An
open thread, or the files, covers the channel — header and composer included — and its close control is the way
back; what it covers is hidden from a screen reader and from Tab until it closes. A thread that covers the channel is a step
in the browser's history (#3035): Back closes it onto its message, the feed and the reply's draft as they were, Forward and a
reload open it again, and its close control and `Esc` leave no step behind. Closed before the message is drawn (a slow
reload), the message has the focus as it comes, unless the person has gone on (#3043). Opened by an address — a link, the inbox, Search,
Followed, the open questions — it is on that address's step, and Back goes where the person came from. Beside the feed a
thread is no step; a window narrowed or widened with one open keeps to where it then is, and a step already taken is still
Back's.
Purlay is not a mobile product in Phase 1 (`PRD.md` §4), but it must not be broken on a narrow
window.

**The inbox** (D-106, D-153, D-162, D-208). What the person was told in this workspace, newest first, in one
full-width column like the feed — the shape the open questions, search and saved share (D-158): a
**category** — **All**, **Mentions**, **Direct**, **Threads** (replies and resolutions) — in the address
(`?category=`), a line of tabs, and **All** or **Unread**, the filter at the right end of that line and under it
where both do not fit (D-489), both asked of the server, so what waits is found however old — then **Today** and **Earlier**, each a card of rows. A row says who, why and where,
with the message under it in two lines at most; unread is a dot at its edge and the line in full ink,
read is muted. Opening a row takes the person to the message and reads it; **Mark read**, beside the
row on a pointer's hover or a keyboard's focus, reads it without going; **Mark all read** in the header
reads what is on screen. A row read in the Unread view stays there, muted, until the person looks again,
so nothing moves out from under the pointer. Unread with nothing waiting says *All caught up*.
A reply names its thread by the root's first line — *In “…”* — and says whose thread it is: *replied in
your thread* when the person started it, *replied in a thread you're in* when they only replied in it.
**One thread's replies of one day are one row** (D-162), where the newest of them sits: *3 new replies
in “…”*, the newest replier's avatar, who replied (*Alice, Bob and 1 other*), the newest one's time and
words, unread while any of them is. Opening it, or its **Mark read**, reads every reply it gathers.

**The rail's Inbox** (D-208, amended). On every width it is the link to the inbox's page; no panel opens
over the screen. It carries no count of its own (D-110). In a category, **Mark all read** reads the rows
shown — "up to the newest" is the whole inbox's, and would read what the other categories hold.

**The Reminders tab of Saved** (D-315). The messages the person asked to be reminded of, the soonest first,
each row saying when (the absolute time, in the viewer's zone), who wrote it, where, and its words in two
lines, and opening the message in its conversation; **Change…** opens the date-and-time dialog and **Remove**
cancels, painted at once and put back with the reason if refused. The tab says how many there are, is in the
address (`?state=reminders`), and is read again on opening, when the window is focused again and when another
device changes a reminder. Loading, failed (with Retry) and *No reminders* are drawn as Saved's are. It is
not drawn, and its address is *In progress*, where the server does not remind. It lives in Saved and not in
the inbox because the inbox is what has already happened — a reminder due is its notice — and a pending
reminder is a list the person keeps, as saved messages are. Both are the person's own, and neither depends
on the other.

**A reminder that is due** is a row of the inbox like any other, in **All**: *Your message reminder is due*,
the alarm clock every reminder is drawn with, where the message is and the message under it; opening it goes to
the message and reads it. One on an item (D-522) is a row of **Updates** with the same clock, *Reminder:* and the
item's title, and beside it, on a phone under it, when the item is due: a long title is cut, never the date.

**Invitations** (D-115). An invitation is an address, `/invite#…`, that somebody pastes into the
chat the team already uses.
- **Opening one** shows a card like the sign-in screen's: the workspace's name, until when the link
  opens, and **Join**. A person already in it is offered **Open** instead. Joined, they are offered
  the workspace's public channels to join (in a new workspace, the `#general` it starts with, D-174),
  the three busiest marked **Active** and picked, joined together in one press or skipped; a join that fails part way names the channels it could not join
  and keeps them picked (D-132). A person not signed in
  signs in first and comes back to the same card. The token leaves the address bar as the page loads,
  so it is not left in the history or a screenshot. A link that does not open says so in one
  sentence — expired, revoked, never real or sent to another address look the same, so it says to open
  it again signed in with that address, or to ask for a new one — and offers the way home.
  A person who is **not signed in** is not bounced to sign-in: the page says *You have been invited* (the
  workspace's name is read only with a session, so it is not shown yet) and offers GitHub and, where the
  server sends mail, an email field with **Email me a sign-in link**, and under them *Already have an
  account? **Sign in*** (a link to sign-in; the invitation stays in the tab and the front
  door brings the person back to it). Before the page leaves for GitHub, or asks for the link, it asks the
  server for the invitation's **passport** (`POST /api/invitations/passport`, R51; D-179 §5) — the answer
  sets the cookie GitHub's callback will present, or records the address a link may make an account for —
  and only when it is given does anything else happen. A link that does not open is the page's *does not
  open* state, except where an email address was written: then it is said under the field that it did not
  open for this address, the card stays and another may be written; too many askings are *This invitation is being opened a lot right now. Try again in a
  while.*; any other failure is said in words and nothing else happens. Signed in, the page skips the
  passport and joins as above.
- **Making one** is an owner's or an admin's: **Invite people…** in the workspace menu opens a dialog
  with **Make a link**, the link once made with **Copy**, and a way to the links still open — who made
  each and until when, each with **Revoke** — on the Invitations page. A member does not see the entry.
- **By email** (D-179 §5), from both the dialog and Settings → Invitations, where the server can send
  mail (the same answer the sign-in screen reads, `GET /api/auth/methods`). While that answer loads,
  the form says it is checking; a failure offers **Retry**, and a server without mail says to share a
  link instead. Making a link remains available in all three states.
  An **Email addresses** field above the link takes addresses as chips: Enter or a comma, or a paste of
  several, makes each a chip; × or Backspace on an empty field removes one; an address typed again, in any
  case, is one chip, and at most twenty are taken. A chip that is not an address stays, red with a glyph
  and the words *not an email address* — never colour alone — and is not sent. **Send invitations**
  (*Send 3 invitations*) makes one link and sends the addresses it, as members: there is **no role** to
  choose and no address is tied to the link. The link is shown whatever happens, so a message that
  fails is not a dead end.
  **What the screen says is what the server did, no more.** The letters are handed to the mail server
  after the answer, so the answer is *queued* and the words are *"Asked the mail server to send the
  invitation to 3 people"* with *"It is not confirmed that it arrived. If a message does not, the link
  below works too."* — never *sent* or *delivered*. Each refusal is its own sentence naming the addresses
  and the reason: not an email address; *you have reached today's limit of 50 invitation emails*;
  *this workspace has reached today's limit of 200 invitation emails*; *this server cannot send email*.
  The addresses refused stay in the field, so nothing leaves unsaid; the ones queued are cleared. A
  request that fails says *Could not send the invitations* above the link, keeps the addresses and
  claims nothing. The letter (D-252) is in the interface's language: who invited (their display
  name), the workspace, an **Accept the invitation** button whose link carries the token after `#`, until
  when it works, and that it can be ignored if unexpected; its subject is fixed text, and the names in it
  are cut, stripped of line breaks and of anything that reads as a web address.
  Both entry points use the same form and result wording. Once a link is made, **Make another link**
  makes a separate invitation without leaving the screen; a note says previous links stay open until
  expiry or revocation. Closing the dialog forgets its one-time token, including a response that arrives
  after it closes.
- **Managing links**, on Settings → Invitations, lists every open link, newest first, with **Load older
  links** to continue by cursor. A failed older read keeps the rows already loaded and offers the same
  action to try again. **Revoke** is busy for that row while it asks; a success removes the row and says
  *Link revoked*. If that is the link in the copy field, the field is removed too. A failed refresh after
  a successful revocation keeps the revoked row removed and offers **Retry** beside the refresh error.

**Members** (`ARCHITECTURE.md` §7.4). **Members…** in the same menu lists everyone in the workspace
with a role each: a labelled select where the person may change it, the role in words where they may
not — an admin does not touch an owner or make one. A person's own role is theirs to change (D-111): an
owner steps down once there is another, an admin becomes a member; the row asks first, because only
somebody else can change it back. **Remove** is on everyone's row but one's own — that is leaving
(Sessions & account) — and asks in the row first, because it costs the person every channel. The last
owner is said as such.

**The audit log** (D-26). **Audit log…** in the same menu, an owner's or an admin's, reads the trail
newest first, a page at a time: each entry a sentence — *Doğancan changed Alice's role from Member to
Admin* — and when. An action newer than the client is said by its name, never dropped.
Above it, a card narrows it (D-222): **Person** (Anyone, or one of the workspace's people, as search's
picker), **Action** (Any action, or one in words), **From** and **To** — days in the reader's own zone,
both included, the last one refused on its field when it comes before the first, and nothing asked
until it is put right. Each choice is the page's address, so Back undoes it and a reload or a shared
link keeps it; **Clear filters** appears once something narrows. Narrowed to nothing it says *No entry
matches these filters*, not that nothing has happened. The card's foot downloads what the filter keeps —
all of it, not only what is shown — as **CSV** or **NDJSON**, links the browser saves; the download is on
the log itself. Two by two on a wide window; one under another, full width, on a narrow one.

**Channel details** (D-123, D-154). Clicking a channel's name in its header opens a wide dialog
(`size-dialog-lg`; on a narrow window a sheet that fills the screen) with three tabs, **About** chosen on
opening — one tab in the Tab order, ← → between them, Home and End to the ends, Escape closes. Like every
dialog of the shared kind, it is never taller than the window: its title and Close stay in place while the rest
scrolls under them, with a hairline under the title once something is (D-501). The dialog opens with focus on itself, never on the name, so a key pressed on opening renames nothing; no
dialog opens with a field's text selected. **About**: the **name and topic**, editable by a member of
the channel with **Save** (somebody who has not joined reads them and is told to join); the
**notification level** as three choices, the current one said in words (the header's menu, painted
first and put back on a refusal); for an owner or an admin in the channel, **Posting** (D-243): *Only owners
and admins can post*, a box saved as it is ticked and put back with the reason on a refusal, its hint saying that
everybody can still reply in threads; for an owner only, **History** (D-225): the workspace's window and
what this channel keeps, each in a sentence ("The workspace keeps history for 30 days. This channel keeps
its messages and files for 1 year."), and *Keep this channel's history* — *As long as the workspace*,
the windows longer than the workspace's, and *Forever*; never a shorter one. A choice that keeps less
than now says, before it is saved, what the next night deletes, and its button says it again in red; a
refusal because the workspace now keeps longer is said in those words, and the setting is read again;
and at the foot a **Danger zone** in the danger tone — **Leave
channel** for a member and **Archive channel** for an owner or an admin, each row saying what it costs.
Each of the two asks in place first; done, the person is taken to the workspace and told in a toast.
The last member of a private channel is told to bring somebody in first or ask an admin to archive it.
**Members**, its count in the tab: who is in it, a field to find one by name once there are more than
eight, and **Add people** (the same dialog as the header's: the workspace's people, narrowed as typed,
those who can be added first with **Add**, and anybody already in the channel after them, saying
*Member* quietly with nothing to press, and a sentence above them when that is everybody), and
**Remove** on each row the person may take out (D-172) — never their own (that is Leave): an owner any
row, an admin any but an owner's, a member of a private channel another member's, and nobody's in a
public channel for a member. It asks in the row first — the question says, for a public channel, that
their messages stay and they can join again, and for a private one that they stop seeing it — and on
yes the row goes at once; a refusal puts it back and is said under the list. The person removed, if
they are reading the channel, is told *You were removed from this channel* in its place (a private
one) or sees it as one not joined (a public one), and their sidebar loses it at once.
Workspace **Settings → Integrations** also offers incoming messages from ERP, n8n or other systems
(D-305). An owner/admin chooses a readable named channel; loading, an unavailable channel list and an
empty list are said beside the choice, with Retry where it can help. The channel's existing list/create/
revoke section then opens. Its one-time address and JSON example can be copied, and **Send test message**
posts through that exact address. Success means the chat message was accepted, never an OS push; an
uncertain result asks the person to check the channel before sending again. A channel or workspace
change clears the previous address and pending UI result. GitHub setup is independent of this path.

**Integrations**, for an owner or an admin only — nobody else has the tab: three cards of one shape, each with a
heading, a sentence saying what it is for, its list and its form, and none with a primary button (D-501): the **GitHub repositories**
the channel hears from (D-134) — each with what it posts, its last delivery and why it last failed,
**Disconnect** asking in place, and a form to **Connect** one, which answers with the payload URL, the
content type and the secret, each with Copy, the secret said to be shown only now, until **Done**; and under
them its **Incoming webhooks** (D-245) — each with its name, who made it and when, and when it last posted,
**Revoke** asking in place (what it posted stays), and a form to **Make webhook** with a name, which answers
with the address and Copy, said to hold its secret and be shown only now, with an example of the JSON to post,
until **Done**. What a hook posts is drawn as a person's markdown is, under the hook's name with the word
*webhook* in the caption beside it, never grouped with the message above. A
**Regenerate secret** and **Disconnect**, each asking in place (regenerating says the old secret stops working at once and deliveries are refused until the webhook has the new one, then shows the address, content type and new secret once, as connecting does), and a form to **Connect** one, which answers with the payload URL, the
content type and the secret, each with Copy, the secret said to be shown only now, until **Done**. A
half-typed name survives a look at another tab. A direct message between two has no details: its title is not a button. A group's title opens its
details (D-127): its people, you first, and **New conversation with these people…**, which opens New
message with them already picked — a group's people never change, so more people is a new
conversation.

**A channel's name is typed as it is said** (D-123). In **New channel** and in the details, what is typed is turned
into the name's form as it is typed — *Genel Sohbet* becomes `genel-sohbet`, *Çalışma İzleri* becomes
`çalışma-izleri`: lowercase, Turkish letters kept, another letter's accent taken off, anything else one
hyphen. A capital I is ı in a word that holds a letter only Turkish has, and i in any other: *ÇALIŞMA* is
`çalışma`, *API* is `api`; the word may settle it after the I, and a letter typed by hand is never changed
(`features/chat/channel/channel-name.ts`). Somebody looking at a channel that is archived, or that
they left on another screen, is told which, instead of *not found*. A refreshed HTTP list may arrive before
reconnect; the client still asks for the server departure reason without retaining membership or unsent
messages while it waits (D-303).

**The GitHub connection** (D-23). **GitHub connection…** in the same menu, an owner's or an admin's
too, gives the workspace its one token: a password field and **Save token**, then *Connected since …*
with **Disconnect**. The token is never shown again — the field empties once it is saved — and without
one a link to GitHub stays a plain link, which the dialog says. The help asks for a fine-grained, read-only
token on selected repositories; GitHub is asked about the token when it is saved, and one it refuses is
said under the field (one it cannot be asked about, above the button). A saved classic token with `repo`
is warned about, and a token GitHub later refuses (revoked, expired) shows *Token refused* with when, until
it is replaced — on Settings → Integrations, to an owner or an admin.

**Workspace settings** (D-124). **Workspace settings…** in the same menu, an owner's or an admin's,
renames the workspace: a name field and **Save**, and a sentence saying the address stays `/w/<slug>`,
so links already shared keep working. Saved, the name changes at once in the tab and, without a reload,
in every open tab of every member.

**Another workspace** (D-124). **Create workspace…** in the same menu — offered only to a person this
server lets make one (`WORKSPACE_CREATORS`, D-155) — opens the form `/` shows a person with none — a name and an address — and goes to the new workspace, with Back to where
they were. **A new workspace starts with `#general`** (D-174), its maker in it, and that is where the
form leaves them — from `/` or from the menu — never on the welcome step, which is an invited person's.

**Settings** (D-146). A page, `/w/<slug>/settings/<section>`, opened from the account menu (the person's face
at the rail's foot), the workspace menu's **Workspace settings** and the palette. The sidebar's place holds
its navigation: **Back to <workspace>**, then **Account** — Profile, Preferences, Notifications,
Blocked people, Keyboard shortcuts, Sessions & account, About — and, for an owner or an admin, **Workspace** — General,
Members, Reports, Invitations, Integrations, Audit log, Data & retention. The current page is marked as the
current channel is. Each page: a title, one sentence, then cards; a setting is a row with its label and
a sentence on the left and its control on the right (stacked below 900px). The page is the main area's full width, from its left edge (D-177). A choice
applies when it is made; a form of words has **Save** in its card, enabled once something changed, its outcome said beside
it. On a narrow window the navigation opens as the sidebar does.

- **Profile** — what *Your profile…* held: title, status line, time zone with this device's one press away, saying where none is set
  that quiet hours stay off (#2967); and
  the **Name**, with its own Save, where it is the person's — an account GitHub made shows GitHub's (D-235).
  During a save, the fields and the device-time-zone shortcut are held. Changing the profile's zone updates
  quiet hours on that clock immediately; a profile refreshed after a change on another device does the same.
- **Preferences** — the theme (System, Light, Dark) and the language, each a set of choices shown at once.
- **Notifications** — Deep Work (start, or until when and end), notifications on this device (D-126,
  D-148) — one switch for the open tab's notices and, where the server has push, the closed tab's — with
  where a blocked browser undoes it, and what interrupts in Phase 1 in words (D-12, D-29, D-107).
  While on, **Test notification** requests a notice on this device. Its outcome says the browser
  accepted the request, not that the operating system displayed it; a refusal explains where to check
  permission and device settings. It does not send a chat message or change the channel preferences.
  Then **Quiet hours** (D-234): off, or a start and an end — one earlier than the start runs past midnight, and
  says so — and the days a window starts on, named in the reader's language, read on the clock of the profile's
  time zone, which the card names; with no time zone on the profile it says so and leads to Profile.
  A failed read offers **Retry**. An empty start or end time is said on the field and cannot save the old
  value instead; the controls are held while saving. Email and channel-notification switches keep their
  chosen state while waiting, prevent overlapping writes, and restore the previous value on a refusal.
  **Email** (D-240), only where the server can send mail and the person's address is verified: one check box,
  *Email me about direct messages and mentions I haven't read*, off until checked, applied when it is checked,
  with a sentence saying when a letter goes (fifteen minutes unread, never in Deep Work or quiet hours, at most
  one an hour). The letter ends with a link to `/mail/stop#…`, a page of its own that needs no sign-in: it asks
  *Stop these emails?* and stops them only on its button, so a mail scanner that opens it changes nothing.
- **Blocked people** (D-478) — whom the person blocks, in every workspace of the server, newest first, each with when
  and **Unblock**; empty, it says so. Somebody is blocked from the menu of a message of theirs or from their profile,
  after a question that says what it does and that they are not told. In the place of each of their messages the feed
  and the thread say *A message from somebody you blocked* with **Unblock** beside it: no words, no reactions, no
  actions, and never drawn as a deleted one. Search, the inbox, saved, pins and shared files leave them out.
- **Keyboard shortcuts** — the reference, as a page.
- **Reports** (D-479), for owners and admins — what was reported, open ones first, newest first, with how many wait and how many for
  more than 24 hours. Each says whom it is about, the reason, who reported and when, the words as they stood with where they were
  said, the note, and *Waiting for more than 24 hours* in words, not colour alone. Its buttons delete the message, remove the
  person (both after a question) or close it without action; what is already so is offered as closing the report. The
  server's administration has the same list for every workspace, naming each, with **Suspend account** in place of removing.
  **Report…** is in the menu of a message somebody else wrote and on a profile: a reason, a note if wished, and a sentence saying who
  reads it and that the person is not told.
- **Workspace General** — an owner or admin can set whether members may send new Urgent messages (D-337). The switch starts on. A failed save restores the saved choice.
  Below it, **Forbidden words** (D-480): the list as chips, each with the way off it; a field that takes several at once, parted by
  commas; and, while the list is empty, **Add the starter list**. A message refused for one comes back into the box it was sent from
  with *“word” is not allowed in this workspace*; where something else is written by then, or it carried files, it stays in the
  feed as a failed message that says the same.
- **About** (D-248), for everyone — two cards. **Version**: *This server runs* the version it says it runs, and
  *Newest release*, with its number, the day it was published and **View release on GitHub** (another tab), or
  *Unknown* where the server could not learn it; below, one sentence in a status line — *You are up to date.*
  (also for a server ahead of the newest release, as a build between releases is), *Version 1.2.0 is available.*
  in the warning tone, or *Could not check for a newer version…*, which says the server could not reach GitHub or
  its administrator turned the check off — never drawn as an error, because a server that does not call out is
  working as configured. A version that is not three numbers cannot be compared and says *could not check*. While
  it loads the card is a skeleton; the version and the newest release come in one request, and a request that failed (a refusal, a lapsed session, no network) is an error with **Retry** (*Could not load the version*), told apart from *Unknown*, which is the server's deliberate answer that it could not check. While the version loads, or after it failed, the release-notes window does not open. **What's new**, only where the
  build carries notes for the running version, opens the window below. **Open source**: the licence
  (`AGPL-3.0-or-later`) and the repository, a link to GitHub in another tab.
- **What's new in Purlay x.y.z** (D-248) — a window, once per version per browser. The first screen a signed-in person
  opens after the server was updated shows, over it, the notes of the version the server now runs: its title
  names the version and its description the day it was released. What the release is *about* comes first, when it
  has anything: **Featured** is a light blue block with each big thing as a title and its sentence (at most three,
  D-261), in Turkish in the Turkish interface (D-459; the rest is English, and says so). Then every category is an ordinary list under a quiet heading — a coloured dot, a word (*New* for Added,
  *Improved* for Changed, *Fixed*, *Security*, *Deprecated*, *Removed*) and how many lines it has — never a pill, which
  would read as a button; each line has its area (the bold word it starts with) as a small label above its
  words, drawn as the markdown it was written in, with a hairline between lines. The dot's colour is never the only
  voice: the word is beside it. A link at the foot opens that release on GitHub in another tab. A new release is greeted
  by confetti thrown from the window's two bottom corners, a few seconds, then gone (D-361); opening the notes by hand shows it too; a person who asked for less motion sees none. Long
  notes scroll inside the window, which a keyboard reaches by a stop of its own; its scrollbar is drawn only while the
  pointer is over it (or a keyboard has focus in it), so a quiet window stays quiet. Focus is held in it; **Got it**, the close button, **Esc** and a click on the scrim close it, and each
  of them remembers the version in this browser (`purlay.releaseNotesSeen`), so a reload, a return or another screen
  never opens it again for that version and the next version opens it once more — on a brand-new server as on
  an old one, with no special case. It is not drawn over the setup, the sign-in or the native hand-off, which are
  not the signed-in frame. It shows nothing, and never holds the app up, when the browser's storage cannot be read
  (rather than at every load), when the build has no notes for the version, or when the notes do not load — a notes file that fails to load is not remembered as *none*: the next screen tries again. Another
  browser, or a person who cleared their data, sees it once more. The notes are in English, as written; the frame
  around them is in the person's language. **What's new** on About opens the same window by hand and remembers nothing.
- **A thread's GitHub** (D-246) — under the decision, only where the workspace has an installation in use and for
  a member of the channel: what the root points at (`acme/api#12 · Retry with jitter · Open`, a link built from its
  parts, with its state — *Open*, *Closed* or *Merged*, kept current by GitHub's events and changing under the open
  thread without a reload; nothing is announced or counted unread) and **Link an issue or pull request…**, which takes
  its address on GitHub and says in one sentence that it does not exist or cannot be reached — and **Create GitHub
  issue…**. The dialog first asks for the person's own authorization if there is none
  (**Let Purlay create issues as me**, back to this thread), then offers the repositories both they and the App
  reach, the title and the description — the question, its accepted answer, the decision and a link back, in the
  person's language — and, for a conversation that is not public, a box to choose to copy its words. Below, the
  **review**: the destination (*In acme/api, as ayse:*) and the exact text, down to the hidden marker line, before
  **Create issue**. GitHub not answering says so and offers **Check again** — the same request, never a second issue
  — with the words locked; a refusal is said in its own words and editing afterwards is a new request. Creating one
  does not resolve the thread.
- **Sessions & account** — a **Create issues as you** card (D-246) only where the server has a GitHub App:
  off until the person chooses, *Not allowed. Purlay writes nothing to GitHub as you.*, with **Let Purlay create
  issues as me** — GitHub's authorization screen, coming back to this page with the outcome in one line — and, once
  allowed, *Allowed, as `login`* with **Stop allowing**. Never asked at sign-in. Also first *How you sign in* (D-176, D-562): one list of the ways in, a row
  each with a mark, its name, what is known of it in small print and its own button at the end, under the words on a narrow window.
  *Email address*: the address, what it is for (whether a link sent to it signs in, never on a server that sends no mail), and when a
  link last did. Where it may be changed (`canChangeEmail`, D-565) the row has **Change…**, whose dialog asks for the new address and the
  same proof as the removal below. It never says that an address is somebody's. A change that waits is a box under the row: the new
  address, *Waiting*, that the link works for an hour where one is signed in and that the current address was told, with **Send a new link…**, which opens the dialog
  filled in, and **Give the change up**. The row's own button is away meanwhile, and the focus goes to the button that stands in its
  place. *Password* (below). A row for each provider that is linked, with the login where it is GitHub's: *Linked on Oct 3, 2026. Last
  sign-in: Dec 8, 2026*. A day that is not known is not drawn and nothing stands in for it. **Remove…**
  (*Kaldır…*), which asks *Remove GitHub?* and says that it will no longer sign them in, that their other devices are signed
  out, that signing in with it again links it again, where nothing else will sign in that only a link sent to the address
  does, with the address, and, to whoever allowed it, that Purlay may still create issues as them; below, the password where the account has one, a code where its second
  step is on, and, with a password and no step, one line that offers the step. A wrong one is said under its field and what was
  typed stays. Afterwards the row is gone, a toast says so, and the focus is on the list; one that was gone already is said to be
  no longer linked, with nothing about devices. A first password then asks to sign in again first, with the way to it. Where nothing else signs in the row
  says that it is the only way in, with what to do first where a passkey may be added or a password set, and has no button, and single sign-on's says that an administrator of the server can change it (D-507). There is no **Connect GitHub**: one verified address is one account (D-179 §5), so a
  person who signs in with GitHub on an address they verified by link arrives in the account they have.
  The **Passkeys** row (*Geçiş anahtarları*, D-566) stands after the password, with **Add a passkey…** at its end and the keys in rows
  of their own under its words: the name, or *Passkey* where it has none, the day it was added and the day it last signed in, or *Not used
  yet*. It is not drawn where the account has no key and none may be added. A browser without passkeys lists the keys and says so where
  the button stands; an account at its limit says the limit, as the server gives it, and to remove one first, whatever address its keys are of. A key that signs nobody in here says why, and
  one that is the only way in says so, with the way on, and has no **Remove…**. The way on is the same on every row that is the only way
  in: *Add a passkey first* (*another* on a key's row), with *or set a password* where one may be set, and while there is such a row
  **Add a passkey…** is the card's primary button. Where neither can be done nothing more is said. The row's **…** opens **Rename…** and **Remove…**; a server that takes no passkeys offers no
  renaming. Adding is one dialog of steps: the proof (the password where the account has one, a code where its second step is on, and
  otherwise only **Continue**), *Waiting for you* while the browser's own prompt is open, and then the name, or *Passkey not added* with
  why. While the server saves the key the dialog says so and cannot be closed. **Cancel** closes the prompt. **Retry** (*Yeniden dene*)
  asks the device again with the same options for what is left of their five minutes, so no code is typed twice; past them, or once the
  server has had an answer, it asks for the proof anew and says which. Whatever refuses an addition, the list is read first: a key that
  came to it is added and goes on to its name. One the server surely refused (also for a session that ended, a request not allowed or
  too many of them, with the minutes to wait) is on the device and on no account: the browser is told that it is unknown, which nothing
  waits for, and the person that their password manager may still show it. After a session that ended only the person is told, since the
  list cannot be read. Where the answer and the list leave it open, the title says so, *It is not clear whether your passkey was saved*
  (*Geçiş anahtarınızın kaydedildiği belli değil*), the device is left alone and the words point at the list. A browser library that did
  not load is said as that.
  Closed at the name, the key stays unnamed. A key found removed elsewhere while it is named is said to be gone, and the focus is on
  the list. The focus goes with
  each step and the step is read out. The wait is a person's, not a load's, so it is a turning glyph beside words. Removing asks
  *Remove {name}?*, says that the other devices are signed out and that the device's password manager may go on showing the key; after
  it the focus is on the list, and the browser is told that the key is gone, which nothing waits for.
  The **Password** row says since when it is the account's and when it last signed in, or that the server takes no passwords now, and **Change…**
  (*Değiştir…*) opens a dialog: *Current password* and *New password*, with the policy's rules shown as met, broken or not yet known as
  the new one is typed (the same `passwordProblem` the server runs, §11). A
  success closes it, says *Your password was changed. Your other sessions were signed out.* and keeps this one; a wrong current password is one
  sentence, a refused new one is named by rule, and a wait is told in minutes. Closed, it forgets what was typed.
  For an account that has none and may choose one (`canSetPassword`, D-481) the row says *Not set.* with **Set password…**, whose dialog says what it
  gives — this address and the password sign in too, beside a link — and what follows: the other sessions are signed
  out, an email tells, and where the server requires a second step it is turned on next. One field, *New password*, with
  the same rules, and **Set password**. A session signed in too long ago is told so with *Sign out to sign in again*, as
  deleting the account is; signing in again from either, and from removing a provider, comes back to this page (D-546). Set, a toast
  says so, the row is that of an account with a password, and the focus is on its button. For an account
  GitHub or Google made (`passwordAfterLetter`, D-540) the row says that a link is sent to the address first, and the dialog has no field: that a password is
  possible, and **Email me a link**. Sent, it says where to and for how long, and the button is
  **Send another link**. It is an option: no other screen, badge or reminder speaks of it, least of all on the way in. Not
  drawn where it may not be, with nothing said: the way in of those accounts is the organisation's.
  Then **Two-step verification** (D-236), for an account with a password only — other ways in say their
  provider keeps them: off, *Turn on* asks for the password, then shows the key as a QR code, as text and as
  an `otpauth://` link, and is on only after a right code from the app; the ten backup codes are shown once,
  with **Copy**. On, a row *Backup codes* says how many are left, never which, with *New backup codes* beside it; at
  three or fewer the number is in the warning tone, one line with its mark says what running out means, and the button
  is the primary one (none left has its own words). No number is drawn where the server tells none. An account with no
  password, which cannot make new ones, sees the number and no suggestion. *New backup codes* and *Turn off* each ask for the password and a code (D-504), from the app or a backup
  code, in one field; what was wrong is said at its field — where the server requires it
  (D-239), there is no *Turn off*, and the card says the server requires it. At sign-in, after a right
  password, the form asks for the app's code, or a backup code instead; a wrong code is one sentence, a spent
  or expired step says to start over, and a lock says for how long. The card says that GitHub, Google and single sign-on
  ask for a code only once, to be linked (D-506).
  Next, *Where you are signed in* (D-193, D-562): each live session, this one first, marked *This device*, then the one used last — a Mac by the name it
  sent (*Purlay app* without one) and when it was last active, any browser as *Web browser* with what it was opened with and when
  (*Opened with a password, …*; *Signed in …* where that is not recorded) and, but for this one, when it was last active. Each has
  **Sign out**. On this one it signs out here; on another it asks nothing, takes the row off at once and says it was signed out, or puts it back and
  says why when refused; one already ended elsewhere stays gone, unsaid. At the card's foot *Sign out everywhere…*, which asks first.
  Next, **Your data** (D-241): what an export of the person's own data holds, in a sentence — their account,
  the workspaces they are in, every message they wrote that stands, their reactions, saved items and files,
  and nobody else's words — **Export my data**, and their exports, newest first, as an owner's export lists
  them: being made, a link that works once, downloaded, expired, failed by its reason.
  Then *Leave <workspace>…* (D-152; the last owner is told
  to make somebody else an owner first) and *Delete my account…*, each asking first.
- **General** — the workspace's name, its address (which stays), the **archived channels** (D-232) — each with
  when it was archived, a private one only to its members, and **Restore**; a name taken since says to rename the
  other first — *Create workspace…*, and for an owner only a **Danger zone** with *Delete workspace…* (D-242).
  Its dialog says the workspace leaves everyone at once and is erased after seven days unless an owner keeps
  it, links to the export (Data & retention) for a copy first, and enables **Delete workspace** only once the
  name is typed exactly; a refusal of the name is said under the field, any other above the buttons, and what
  was typed stays. Done, the tab goes to the front door. Every owner of a workspace being deleted sees, under
  the connection's bar in each workspace they still have — and on the front door when it was their last — one
  danger-toned bar: *<workspace> is being deleted: its content is erased after <when>.* with **Keep
  <workspace>**, which takes it back for everybody; a refusal (too late) is said in the bar. Its members see
  nothing: it has left their sidebar, and a tab open on it shows *not found*.
  A link of a server administrator that chose the person's password (D-503 §12) is said in the same places, in a calm
  accent bar: when, from whom, the uses before it on a line each, **Reset password** where a reset would be mailed (else the
  words that send them to the people who run the server) and **Got it**, after which the focus is on the page.
  A screen reader hears it once, politely. What it says stays on the **Password** row in Sessions & account, dismissed or not: one
  quiet line with the same way out, until the person chooses another password.
  On the front door the notice's card stands in the upper part of the page, not centred, so it does not move when its
  creation form finishes loading, and **Keep** is where the pointer went.
- **Members** — a table: person, role, and actions, with a search field and a role filter above it;
  the rules of *Members* below hold unchanged.
- **Invitations** — the email invitation form and link creation, shared with **Invite people…**;
  the links still open, with pagination and revocation, as *Invitations* above says.
- **Integrations** — the GitHub connection, as below; and, only where the server has a GitHub App (D-246), a
  **GitHub issues** card: *Not connected* or *Installed on acme since …* (*Suspended* when GitHub says so, with a
  sentence that nothing is written to it), **Connect on GitHub** (or **Connect again**) — a full navigation to
  GitHub's own screen, where the repositories are chosen — and **Disconnect**. How the trip ended is one line in
  the card from `?github=` (*connected*, *expired*, *refused*, *not an installation you own*, *GitHub could not
  be reached*). Not drawn where there is no App: nothing of issues exists then.
- **Audit log** — the trail as a table, newest first, a page at a time, narrowed by person, action and days,
  and downloaded as CSV or NDJSON (D-222).
- **Data & retention** — the workspace's **storage**: a meter with what is used and the quota in words
  ("1.2 GB of 5 GB") and what is left, in the warning tone from nine tenths and the danger tone, with a
  sentence, once full; the quota is the server operator's to set and the card says so, with nothing to
  change it (D-173) — then how long history is kept, with how many channels keep theirs longer, when
  any do (D-225), and exports.

The sections below say what each does; where they say a dialog from the workspace menu, it is now the
page of the same name.

---

## 3. The message row

```
  (a) Alice  14:32                                   [☺][↩]
      ╭───────────────────────────────────────────────╮
      │ The retry backoff is 4s because the upstream  │
      │ rate-limits at 15/min.                        │
      │ ┌──────────────────────────────── ts ─┐       │
      │ │ const backoff = 4_000;       Copy   │       │
      │ └─────────────────────────────────────┘       │
      ╰───────────────────────────────────────────────╯
      👍 3   🎉 1
      ○ Open · 4 replies · last 12m ago  Show thread T

                                                   14:35
                          ╭───────────────────────────╮
                          │ Ship it — I'll watch CI.  │
                          ╰───────────────────────────╯
```

- **A GitHub pull request or issue linked in the words is a card under them** (D-2, D-23): the
  kind, `owner/repo#number`, its state in words, its title as a link that opens in a new tab, who
  opened it, and for a pull request its checks (a glyph and a word) and its review decision when
  GitHub has them — never their avatar, which is another host's image (#110). Up to five, in the order
  written. A link with no card — no token, nothing there, GitHub silent — stays a link, with nothing
  drawn and nothing said.
- **A code reference is a link into the channel's repository** (D-223) when the channel has exactly one
  GitHub feed: a path with a source extension — `src/retry.ts:14`, `apps/api/src/x.ts#L10-L20`, the
  compiler's `src/x.ts(14,5)` — opens the file at that line on the default branch, a bare file name in
  inline code (`` `retry.test.ts` ``) searches the repository for it, and a commit's SHA (7–40 hex, a
  letter and a digit) opens the commit. In prose and inline code only, never in a fenced block, which is
  code to read and copy. Drawn as any link is — underlined, so not by colour alone, opening in a new tab
  and saying so to a screen reader, a stop for the keyboard. No feed, or several, and nothing is linked
  that the words did not link.
- **A link to a picture is the picture, under the words** — up to three, in the order written, each a
  link to the original, drawn through the API's proxy so the picture's host never sees who is reading
  (#110). One the proxy cannot show draws nothing; the link stays a link.
- **A file sent with the message is under the words** (D-109 §6): an image as its thumbnail, in a box
  shaped like it and kept before it loads; any other file as its name, its size and a download — and a
  text file up to 512 kB (a CSV, Markdown, code by its extension) **Preview** beside it, read only when asked
  and kept: a CSV's first fifty rows as a table and how many more, Markdown formatted, code coloured in its
  language, in a box that scrolls, through the same renderer as a message (D-210). An
  image opens the **image viewer** (D-159): the picture over the whole window on the navigation's dark
  tone, fitted to it and never enlarged, with its name, who shared it, its size and when, **Download**,
  **Open original** in a new tab, and Close. Esc — whatever is focused —, the close button or a click
  beside the picture close it, and focus goes back to the thumbnail; `←` `→` step through the message's
  pictures and stop at either end; on a window under `size-narrow` their buttons stand at the foot, either side of
  "1 / 2", and the picture has the window’s width. While the picture loads its thumbnail stands in its place; one that
  does not load says so, with Retry. ⌘/Ctrl-click still opens the image in a tab.
- **A fenced block named `md` or `markdown` has two views** (D-259): *Source*, as every block, and *Preview*, the
  Markdown drawn as a message is (links, lists, quotes, tables; raw HTML is words), chosen by two buttons in its
  header. Copy is the source in both. A Markdown **file's** preview (the eye beside it) opens on *Preview* with
  *Source* one press away, in the block's own box — and neither ever lets what it draws stretch the feed: a
  preview that scrolls the page away from the button that opened it is a defect.
- **A PDF is read inside the conversation** (D-287). Its existing Preview action expands a named
  reader below the file card; opening another PDF closes the first. The toolbar offers previous/next,
  direct page selection, Fit width and zoom, Download and Close. Its viewport uses the shared
  attachment-preview height and the conversation's width: enlarged pages scroll inside it, while the
  controls remain outside that scroll. Text can be selected when the document has it; an image-only
  page says so and retains its download. The view fits narrow screens and both themes; the document
  keeps its own colours. Escape from the reading region closes it and returns focus to Preview;
  a child control or tooltip retains its own Escape behavior.
  Every open, reconnect and return from a hidden tab reads the authenticated bytes again. Going
  offline, hiding, closing or losing the containing message/channel disposes the worker and page;
  late work cannot restore them. Loading, paused, retryable failure, password-protected and over-limit
  states stay explicit and keep the original download. The numeric bounds have one owner,
  `features/chat/messages/pdf-limits.ts`.
- **One edge, no bubbles** (D-187, which reverses D-119 and returns to D-100's flat rows). Every message — yours included — hangs from the left of
  the feed, with an avatar in a fixed column and the author's name over the first message of a group, the way
  Slack draws it. There is no bubble and no tint: the words sit on the page, so a code block, a table or a quote
  has the whole column — a heading is sized by its level (D-189) and a fenced block is coloured by its language (D-188) — and a ` ```diff ` block is drawn as a diff — numbered lines, added and removed in
  colour and in words, **Unified** or **Split** on a wide window (D-133). The channel's feed and composer are one
  column, the main area's full width (D-177). Direct messages are the same rows: a conversation with one other
  person is not drawn differently from a channel.
- **A person is named by their name** — the display name, as the sidebar names them — wherever they
  are named in words: the feed, a direct message's header, the inbox, search, the open questions,
  *Resolved by …*, and what a screen reader hears of a row. The handle appears only where it is the
  point: an `@mention`, the profile's handle line, and beside the name where people are picked.
- **The header line** is over a group's first message: the name, then the time in the mono face.
- **Consecutive messages** from the same author within 5 minutes hide the avatar and the header;
  their send time (`HH:mm`) shows on hover or keyboard focus, in the avatar's column. Hovering
  over the time shows the full date and time.
  The avatar belongs to the group's first message, so a message arriving below never changes one above.
- **Hover controls** are one floating bar — hairline edge, the float shadow — on the row's own top
  edge, in its right corner (D-150, amending D-119 §6; D-187 puts every message on the left, so the
  corner is the same for all). It never reaches above its row, so it never covers the row above or
  the name over a message; it never reflows the row, and the row under the pointer takes the lightest surface tint (`surface-050`). **One bar on
  the page**, across the feed and the thread panel: the row under the pointer, or the focused row
  while the keyboard is in use; a row whose menu is open keeps its bar. A thread's root, drawn in the
  feed and at the top of the open panel, is two rows: only the copy under the pointer shows it. On a
  phone the row tapped is the one.
- **A message's controls are reached from its row** (D-168): the list is one Tab stop, and Tab from
  the focused row walks that row's links, blocks, files, cards, chips and bar before leaving the list
  (§7). Every control stays clickable and readable on every row.
- **The bar holds** React · Reply (a thread's root) · Save · Pin · More (on a touch screen Save and Pin are in More alone, D-500), each the same square
  control on every window, each with its tooltip and its key where it has one (Reply `R`). **More
  is on every message**: Copy text, Save and Pin again, **Remind me…** (below), then Edit (`E`) and Delete on your own; an
  owner or an admin may delete anybody's, told it goes on the audit trail. React opens the quick
  set as one row of tiles, the name of the one reached under it and yours marked as chosen, opening
  upward and kept inside the feed so it never covers the composer. More opens upward too but is placed against the window,
  flipping down where there is no room above (D-466); a menu longer than its room scrolls inside and says so with a fade and a
  chevron at the edge that has more. Shift+F10 or the ContextMenu key on the message opens the same menu under it, and ⌘K offers the
  same acts first, with Reply and Add reaction (D-536). On a touch screen More opens the same list as a sheet along the window's foot
  (D-539): the quick reactions in a row at its head, rows 44px high, Remind me… a page of it with Back.
- **A message that mentions you** tints your own `@name` in the text (a pale accent wash with the accent's text, D-321), and says so to a screen reader;
  the message has no edge (D-119 §5, amended). A **quotation** is a recessed block with a quote glyph,
  never an edge, so the two cannot be mistaken for each other.
- **Timestamps** are relative under an hour, then `HH:mm`, then `MMM D`. Absolute time on hover.
- **Reactions** sit below the content, above the thread affordance, as soft pills (D-209): no frame,
  the accent's tint under the pointer, yours in it and heavier. A chip's tooltip says who:
  "You, Alice and Bob reacted with 👍"; past three, two names and how many others (D-150). On a touch screen a chip is 32px high
  and pressed 44 by 44, never over its neighbour (D-500).
- **Edited** and **Pinned** share one line under the words, apart from each other.
- **Save for later** sits beside React on any message the person can read (D-128): marked at once,
  put back and said with Retry if the server refuses; a saved message's mark is filled.
- **Remind me…** is in every message's More menu, after Pin (D-315): on any message the person can
  read, a channel's, a thread's reply or a conversation's, and on a phone as on a desktop. Its submenu
  offers *In 20 minutes (13:20)*, *In 1 hour (14:00)*, *In 3 hours (16:00)* — each saying the clock time it comes to (D-319) — *Tomorrow at 09:00*, *Next Monday at 09:00* — the
  viewer's own clock, so a clock change moves the hours and not the 09:00, and next Monday is never
  today — and **Pick date and time…**, a dialog with the browser's date-and-time field in the viewer's
  time zone, a minute ahead at the soonest and a year at the latest, starting on tomorrow morning; a
  time that will not do is said under the field and nothing is asked of the server. A message that has a
  reminder reads *Reminder: <time>* in its menu, with **Change…** and **Remove reminder**, and carries
  the same words, quiet, on the line under its words with *Edited* and *Pinned*. Painted at once; a
  refusal puts the mark back and says which reminder failed, with Retry when trying again could help.
  The first one chosen says *Reminder set for <time>*. When it falls due the reminder is a notice in
  the inbox — *Your message reminder is due*, the message quoted, opening on the message itself.
- **The day** is a label at the column's left edge with a rule after it. (D-110)
- **Copy link** is first in every message's **More** menu (D-149, D-150): the
  message's whole address on the clipboard, said with *Link copied*, or, when the browser refuses,
  that it could not be copied.

### 3.1. Delivery state

| State | Appearance | Behaviour |
|---|---|---|
| `sending` | Full opacity, subtle clock glyph beside the time | Paints in < 16ms, before any network call (`PRD.md` §5) |
| `sent` | Glyph removed | On `ACK`. **The row does not move** — the id was final from the start (D-8) |
| `failed` | The message's left edge in the error colour, "Retry · Delete" inline | After 3s with no ACK. Never disappears silently. The send goes once more behind the row, and the row turns to `sent` by itself when that is answered (D-82) |

**Writing is a member's** (D-156). A public channel the person has not joined is read with a bar in
place of the composer — *You are reading #name without being a member* and **Join** — and a send that
was already on its way when they left, or that reached the server some other way, is `failed` with
the reason in words: they are not in the channel, and joining it is how to write there; Retry then
sends it. Reacting, editing and resolving there are refused the same way, said as a toast.

**An announcement channel's feed is its owners' and admins'** (D-243). For anybody else in it the composer's
place says *Only owners and admins post in this channel. You can still reply in a thread.*; a thread's composer is
there as in any channel. The header carries a megaphone beside the star, for everybody, named *Only owners and
admins post here* to a screen reader. A send refused because the person's role changed under a stale screen is
`failed` with the reason in words: only owners and admins post here, and a thread is the way to answer.

The `sending` state is deliberately **not** dimmed to 50% opacity. Dimming implies "not real
yet"; in an optimistic UI the message *is* real, and flickering opacity on every send is visual
noise on the most frequent action in the product.

---

## 4. Threads — the wedge

### 4.1. In the feed

A root message with replies shows one line beneath it:

```
  ○ Open · 4 replies · last 12m ago  Show thread T
```

Clicking it, or pressing `T` on the focused message, opens the thread **in the panel** on the
right (D-122). The affordance is absent when there are no replies — an empty thread control on
every message is clutter that teaches people to ignore that region. While a root's thread is in
the panel, its line is filled and says **Thread open**, so the eye finds where the panel came from. The line is as
wide as what it says, under the message's words and from their left edge (D-177, D-187) — never the
status a column away from the message it is about. On a phone, where the status and **Show thread** do not
fit on one line, the words go under the status, so the last reply's time is not cut.

### 4.2. The panel

```
  ┌ Thread · #api ────────────────── [Follow] × ┐
  │ (AC) Alice  14:32                           │
  │      ╭ The retry backoff is 4s because… ╮   │
  │ ○ Open · 4 replies · last 12m   [Resolve ⌘⇧R]│
  │ ─────────────── 4 replies ───────────────── │
  │ (BO) Bob  14:35                             │
  │      ╭ Is that documented anywhere? ╮       │
  │                 ╭ Only in the postmortem. ╮ │
  │ ╭──────────────────────────────────────╮    │
  │ │ Reply…                             ➤ │    │
  └─╰──────────────────────────────────────╯────┘
```

- **Bookmarks** sit in a row under a channel's header (D-218): the links its members keep at hand, each
  opening in a new tab. A member adds one with **Add a bookmark** — an address (a bare domain is read as
  `https://`) and a name, the site's own if left empty — and removes one with × on its chip, with **Undo** in
  the toast. On a touch screen no × is drawn over the chip: a finger held on it opens a sheet with **Copy link**
  and **Remove the bookmark**. Someone who can see the channel but is not in it reads the row and changes nothing; with
  nothing to read, they see no row at all.
- **Forward…** is in a message's **More** menu for a member (D-217): choose a channel or a conversation you
  are in, by name, add a note if you want, and it is sent there as your message ending in the original's
  link. **A link to a message of this workspace is drawn as a card** under the words — who, where, when and the
  start of it — for whoever may see the original, and as *This message is not available to you* for whoever
  may not: forwarding a private message shares a link, never its words.
- **Quote reply** is in a message's **More** menu for a member (D-213): the part of the message the person
  selected, or all of it, goes into the composer it answers in — a reply's thread, a root's channel — as a
  markdown quote with its author's name (never an `@`, so quoting does not notify) and a link back, after
  what was already written, the caret under it, focused. A message over a thousand characters is quoted
  to its start.
- **Mark unread from here** is in a message's **More** menu for a member (D-212): the channel's read
  position moves back to just before it (a reply marks its thread's root), the sidebar and the badge show
  it at once, and the channel the person is looking at is not read again by being looked at — not at the
  bottom, not when a new message arrives, not on leaving — until it is opened again. Refused, a toast
  says so and the channel reads as before.
- **One thread at a time.** Opening another replaces it. A channel opened again opens with no
  thread, unless Back or Forward comes to a thread's own step (§2) or its address names one (`?thread=`, from the open
  questions and the inbox), which
  opens even when its root is older than the feed's first page — or a reply's link does (§6).
- **The header** names it — *Thread · #channel*, or the person's name in a conversation — and its
  close control (`Esc`) closes it. Beside the close control, **Follow** (D-161): a toggle with one
  name, pressed while the person is told of new replies — a bell — and not pressed with the struck
  bell a muted channel shows; its tooltip says what pressing it would do, *Get notified about new
  replies* or *Turn off notifications for replies*. Somebody who started or answered the thread
  follows it until they press it; replying again does not follow a thread let go again. It paints at
  once and a refusal puts it back with a toast, and Retry when trying again could help. Until the
  state is read it is there and disabled, so the header does not move; when it could not be read,
  its tooltip says so and pressing it reads it again. A mention in the thread still arrives.
- **The root**, its status and **Resolve / Reopen**, a rule labelled *N replies*, then the replies as
  the feed draws them: one edge, grouped by the same rule (§3). The reply box is at the bottom, and
  keeps its draft per thread like the channel's (§5). There is no "also send to the channel": the
  product has no such thing.
- **Focus**: opening moves it into the panel at once, whatever its root's state — the heading, or the
  reply box after Reply or `R` once the root is there — and closing puts it back on the root's row in
  the feed. A root with no row there (opened from the files panel, the inbox or an address) gives it
  to what opened the panel, if that is still on the page, or else to the main region: never to
  nothing. The panel is a complementary region labelled by its heading.
- Thread depth is capped at two levels by **invariant I-1** (`SCHEMA.md` §11), which owns the
  rule. The interaction consequence is what belongs here: a reply has no thread affordance of
  its own, so the limit is never something a user can bump into. Unbounded nesting is how a
  thread becomes unreadable.

### 4.3. Resolving

`Resolve` is available to any member (`ARCHITECTURE.md` §7.4) on the **root** message only.

On resolve:
1. Resolved from the panel or the root's row while it is open, the thread folds away with a short
   animation and the panel closes — the only place in the product with a non-instant transition,
   because a state change that reorganizes the reader's view needs to be *seen* to be understood.
   Focus returns to the root. Resolved by somebody else, an open panel stays and only its status
   changes (D-122).
2. The affordance line becomes `✓ Resolved by Alice Chen · 4 replies`.
3. A `system_event` message is **not** posted. The resolution is metadata on the root, not
   another line of chatter in a product whose thesis is less noise.

A resolved thread still opens on click, still appears in search, and never hides its
parent message. Reopening is the same control, inverted.

### 4.4. The open-questions view

Reached from the palette (`Cmd+K` → "Open questions") or the workspace header. It lists
unresolved root messages that have at least one reply, workspace-wide, newest first, grouped by
channel — backed by `idx_messages_unresolved`. **Show** and **Order** are the lists' filter. A question's quiet line
says its replies or *Unanswered*, the last reply (heard, not drawn, on a phone), how long it has waited and its owner, on a
phone in two lines where the owner's name needs them (D-489). An empty list says what was asked for.

Opened from a channel's header it is **narrowed to that channel** (`?in=`): only its questions, its
count on the tab, Feed back to it, and *Show every channel* to widen it again.

This view is the product's argument in one screen: *these are the questions your team has not
finished answering.* Slack cannot produce it at any price. It ships in Phase 1, not later.

---

## 5. Composer

Directly editable formatted text is the default (owner's D-181 amendment). **Markdown** opens the raw
GFM source; pressing it again returns to formatted editing. The button is pressed in source mode,
the browser remembers the choice, and switching modes preserves the draft and selection. What is
stored and sent remains GFM. **A formatting row above the text** has a button for every
construct the renderer draws — bold, italic, strike, link, bulleted list, numbered list, quote, inline code,
code block, table (two columns and a row to fill in, its first heading selected, D-210) — and the Markdown toggle
at its end; under the text sit the mention, an emoji picker and the file
attach. Buttons and their shortcuts apply formatting immediately; source mode inserts the equivalent
Markdown (D-110, D-181). **On a phone the row is behind `Aa`**, first of the buttons under the text: closed at first, then as this browser left it; its keys work
either way (D-500). Where the buttons have no line between them, what sends takes a second one, at its end: with the delivery choice narrower than 360 (a direct message, or once a name is being written), and with the length count showing up to 390. **A thread's
box has the same row** (D-164, D-181): the key hints are not drawn anywhere (D-362; a screen reader still reads them) and in the panel's width Send is the icon alone.

The **emoji picker** is a grid of four groups (faces, hands and people, work, symbols), arrow keys move
through it, `Enter` writes the emoji where the caret is and the focus goes back to the box; `Esc` closes it
with nothing written. Both formatted and source modes remain editable, keep the formatting controls
available, and support Send. `Mod+Shift+P` changes modes and focuses the text. Both modes stay within
twelve text lines or 40% of the current viewport; longer content scrolls inside.
The writing area starts at two lines and grows for soft wraps as well as typed newlines. On narrow
screens the text is at least 16px and the send button is an icon; with a keyboard the visible Send
label is visible; the keys that send or break a line are described to a screen reader, appropriate to a normal message or an open code fence (D-362).

**Active formatting** follows the caret and text selection. Emphasis, list and quote controls
show their pressed state with the existing selected colours and `aria-pressed`. Code-block insertion
shows its current context in the same colours and an accessible description, without claiming to be
a toggle; link and table stay insertion actions. A mixed selection is never claimed as fully formatted. Nested lists identify
the innermost list, and escaped markers or markup written inside code are not emphasis. The source
remains ordinary Markdown and the existing button/shortcut actions are unchanged.

**Add a link** opens a small form, from the button or `Mod+Shift+U`, preserving the current selection.
Selected words prefill its display text; a selected full URL prefills its address. The renderer’s
`SafeHref` policy accepts HTTP, HTTPS and mailto addresses. A refused address is explained in place;
Cancel/Escape changes nothing and restores focus to the writing area. Insert writes escaped Markdown
at the original selection, without sending. A channel or account switch discards the form.

With the caret or selection inside one existing link, the same control opens **Edit link**, prefills
its address and exact label, and offers Save and Remove. Changing only the address preserves label
whitespace and bold/italic styles. Remove keeps the label. An unlinked URL/email stays plain text after
sending or reloading; source may use an empty-destination label to prevent automatic relinking.

**Clear formatting** removes inline styles and link marks from the selection and returns its affected
blocks to ordinary paragraphs, preserving other text, code indentation and blank lines. With only a
caret it clears the current paragraph. Both editing modes support this action. It is one undoable
operation in formatted editing. A code block also exposes **Continue in a normal paragraph**, which
keeps all code and focuses a paragraph after it, reusing one already there.

Drafts flush synchronously when the page hides and when the tab becomes hidden, as well as after
300 ms idle and on channel/thread changes. Every write checks the current account and storage owner.
A failed save keeps the current text editable and shows a localized notice with Retry; a failed
deletion warns that the old draft may reappear. Retry restores focus to the writing area. Storage
that is blocked or full cannot be guaranteed to persist text; sending remains available.

A **face typed as text** — `:)`, `:D`, `;)`, `<3`, `xD` and the rest of the list in D-253 — becomes its emoji when
the word ends: at a space, a new line or the send, and only when it stands alone, never inside code. `Backspace`
straight after puts the face back as it was typed, and that one stays.

| Key | Action |
|---|---|
| `Enter` | Send — except inside a code fence that is still open, where it is a newline (D-188) |
| `Cmd/Ctrl+Enter` | Send, wherever the caret is (on a phone `Enter` is a new line and the Send button sends); the hint under the box names it while the caret is inside a fence (D-188) |
| `Shift+Enter` | Newline; in a list or a quote it carries the list on, and an empty item ends it (D-181) |
| `Cmd/Ctrl+B` `I` `E` | Bold, italic, inline code |
| `Cmd/Ctrl+Shift+X` `U` `7` `8` `9` `P` | Strike, link, numbered list, bulleted list, quote, Markdown source (D-181) |
| ` ``` ` then `Enter` | Opens a code block; see `Enter` above |
| `Cmd/Ctrl+Alt+Shift+C` | A code block round the selection, or an empty one (D-188). Not on AltGr layouts that type a letter there |
| a backtick over a selection | Wraps it in inline code instead of replacing it (D-188) |
| `↑` on an empty composer | Edit your last message |
| `Esc` | Cancel edit / close the thread panel / close palette |
| `@` and a letter | Member autocomplete: who a mention here would reach, found by display name or handle without case or accents; `↑` `↓` move, `Enter` or `Tab` writes `@handle`, `Esc` closes it, and `Enter` while it is open never sends (D-110 §8). **`@here` and `@channel` are not offered and are rejected on send** (D-12) |

The editor of a sent message takes the composer's Enter, Shift+Enter and formatting keys, and the same
IME and phone rules; it has no preview, no `↑` and no `@` list (D-188). What was typed in it is kept until it is saved, cancelled or
emptied: `Esc`, another channel and Back leave it, and it opens again with the words and the line that says so (D-520).

**Cancel lets go of what was written, in every form** (D-549). **A form left without its Cancel**, by Escape, the ✕, a press outside or Back, opens again as it was left, for the page's life, and says so under its first field: *The draft
you closed is back* and **Clear**, which shows what is saved and puts the focus in that field. Where something it changes was saved
anew meanwhile, the line names it before a save puts the person's in its place, and a screen reader is told. Where
that is found only as Save is pressed, nothing is sent, why comes into sight, and the next Save sends theirs. Only what the person
changed is kept and sent, and a change to a list is laid on the list as it is saved then. A form that makes something opens again the
same way; who leads a new project and who sees a new view are chosen again each time, and the line says so where one had been chosen:
*Choose again: Lead*. A password, a secret, or an address with one in it is never brought back; it is asked for in the same
line: *Enter again, as secrets are not kept: SMTP password*. Where an earlier press whose answer was lost had made the thing after all, that is
said in place of *Created*, and what was written since stays. So far: Edit project, New project, New view, New
idea, an idea's edit, an idea turned into work, a project's field, new or edited, the reason of Finish anyway, a
message's edit, and in Settings and Administration the profile, the name, a workspace's name, the words to forbid, the quiet
hours, a company's domain, connection and directory, the server's connections and its name; and in Chat New channel, a channel's
name and topic, a channel group, a bookmark, a report, a forward's note, a reminder's time, a thread's question and decision, a
GitHub issue and a link to one, a saved search's name, an incident's runbook link, a repository to hear from and a webhook,
whose address is asked for again (D-520).

Pasting an image uploads immediately and inserts a placeholder; the message can be sent while
the upload is still in flight, and it goes when the files land **even if the person has moved to another
channel or closed the thread** (D-171): the files and the waiting send belong to the place, not to the box
on the screen, and are there when the person goes back. If a file fails meanwhile the send is held, a
toast says where it was not sent, and the words and files wait there with the reason. **A file that did not upload says why under its name** (D-159), in
words from what the server answered: larger than the limit, an image past the side or pixel bound, an
image that cannot be read, a type not accepted, the workspace's storage full and how much room is left,
too many files waiting, no connection, the server busy, file storage unavailable, the session ended, no
longer having access to the workspace (D-164). A picture that has landed is shown small beside its name, before it is sent.
Retry is there when trying again can be answered differently; Remove always. Pasting over 12 lines of text is inserted as a fenced block
on lines of its own, unless the caret is already inside code or the pasted text is already a code block (D-205).
The fence is longer than any inside the source; indentation and trailing blank lines survive copying.
The undo toast removes automatic formatting while keeping the pasted text and subsequent edits. If the block
has changed or cannot be identified uniquely, Undo keeps the current draft and explains why.
Quote formatting preserves list markers, nested quotes and blank lines; applying it again removes one outer quote.
Enter follows the renderer's fence rules, including tildes and longer fences, in both composers and message edits.
**What a paste becomes** (D-210): a spreadsheet's rows or a CSV become a table;
formatted text from a document, a page or a mail keeps its emphasis, links, lists, headings, quotes, code and
tables as markdown (an editor's coloured code is plain words); a long paste of code is a block named in its
language. A table or formatting says so with **Paste as text** one step away, a block of code with Undo, and
either keeps later edits as above; inside code a paste is always the words as they are, and
`Cmd/Ctrl+Shift+V` pastes the words as they are anywhere. A block always starts on a line of its own — after
words on the same line a fence is not one.

**What else a paste is** (D-259). *Words win over a picture of them*: a spreadsheet's range or a Word table
comes with a picture of itself, and its words are what was copied; a screenshot, with no words, is uploaded
and named for the second it was pasted (`pasted-image-…png`), and so is a file listed only under the
clipboard's items. A file copied in the Finder or the Explorer keeps its own name. *One line of code* —
a shell command, a path with its line, `FOO=bar`, a whole statement — becomes inline code, and only when the
whole line is that; a sentence with a command in it, an IBAN or an amount stays words. *A few lines of
certain code* (JSON, SQL, Go, Python, a stack trace…) are a block in their language; `Owner: Ali` over
`Due: Friday` is a chat message, never YAML. *Markdown someone wrote* — a note with headings, lists, a table or
a link — is drawn as Markdown and not shown as a code block. *A URL pasted over selected words* makes them the
link. *A column of numbers in a table* is aligned to the right, its words untouched. *A text of 500 lines or
more, or more than a message holds, or a table of more than 200 rows* stays where it was pasted, and a row
under the box asks whether to send it as a file (`.md`, `.txt`, its language's, or a `.csv` Excel opens):
**Send as file** takes the words out and uploads them, **Keep as text** closes the row; it stays until
answered, until the words are edited away or the message is sent, and is never a toast, which a phone's thumb
would miss. **Code or a code block?** — inline code is a word or a line in the middle of a sentence; a block
is lines of its own, in a card with Copy and Wrap, coloured in its language.

**Lists and tasks** (D-259). A **Task list** button in the formatting row marks the lines it touches with `- [ ] `
(and takes them off again, box and all); `Shift+Enter` in a task carries on with an empty box, an empty task ends
the list. A list copied as plain words — `•` bullets, `☐` `☑` boxes, `1)` numbers that count on — is pasted as a
Markdown list, **Paste as text** one step away; a dash is never read (it is a speaker in a dialogue), and neither
is a lone bullet or a `2)` out of order.

**Emoji by name** (D-314). A `:` and at least two letters at the caret open a list of up to eight emoji whose name
starts with, then has a word that starts with, then contains what was typed (no case, no Turkish marks); arrows move,
Enter or Tab write the emoji in place of the colon and the letters, Esc closes the list for that colon, and Enter
never sends while it is open. `:tada:` written out, closing colon included, becomes the emoji whether or not the list
was showing. It is not offered after a letter, a digit, a colon or a slash (`12:30`, `a:b`), inside code, or for one
letter, so `:D` and `:P` stay faces typed as text. What is sent is the emoji, never the name. Both writing modes and a
thread's box have it.

**Slash commands** (D-214). A `/` at the very start opens a list of commands, narrowed as letters are
typed; arrows move, Tab (or Enter, until the command is whole) writes it out with a space for its words, Esc
closes the list. Each is a door to what the product already does, painted, refused and put back as its
button is: `/me` (the words in italics), `/shrug`, `/topic` (nothing after it clears it), `/mute`,
`/unmute`, `/star`, `/unstar`, `/invite @name`, `/leave`, `/deepwork 30m|1h|2h|tomorrow|off`, `/search` (with
the search field's operators, D-224).
What is done is said in a toast; what is refused, under the box, with the words kept. An unknown `/word` is
not sent and the line says which commands there are; `//` at the start sends a slash as words; with files
attached, a line is words.

An account change replaces the previous account's private composer, attached files and queued sends,
even if the browser quickly switches back to the same account. Old upload completions cannot send
through the new account. If enqueue itself is refused, the current composer keeps its words and files
and says *Your account changed. Review this message and send again.* A refused offscreen enqueue keeps
its draft and files for deliberate review instead of repeatedly trying to send. A normal channel or
workspace switch within the same account still preserves waiting uploads and drafts (D-300).

**Drafts** persist per channel in `localStorage`. Losing a half-written message on a channel
switch is unforgivable in a tool people live in. With several tabs on one place the newest words are the ones kept, and a tab
in which nobody wrote takes none away (D-215).

**Delivery** (D-337). Where the message may ask more of its recipient — in a direct message, or once the words name somebody — a native *Delivery* choice (*Standard*, *Important*, *Urgent*) appears beside Send (a flag for *Standard*, the plane being Send’s, and an arrow pointing up, where its menu opens); it goes back to *Standard* after each send and is not offered, nor sent, where the words no longer name anybody. In a workspace with Urgent delivery disabled, the composer offers *Standard* and *Important* and resets an unsent Urgent selection to *Standard*. On a phone the choice is its glyph alone — the flag, or a bell on its filled tone for the others — and its name says which (D-500). An important or urgent message is drawn with its word and a bell glyph (never colour alone) on the line under its words; a deleted one is not. It waits in Deep Work like any message.
An unread Urgent direct message or mention can re-alert a registered device every two minutes during its first twenty minutes (D-358). Reading it on any device stops the repeats.

**Send later** (D-316). Beside Send, in a channel's box and in a thread's, an icon button opens a menu of times:
*In 1 hour (14:00)* (the clock time said, D-319), *Tomorrow at 09:00*, *Monday at 09:00* — left out on a Sunday, when it is tomorrow, and on a Monday,
when it would read as today — and *Pick date and time…*, a dialog with the browser's date and time field, in the
person's zone, from a minute to a year ahead; a time outside that is explained under the field and not
accepted, and a good one says when it will go. Choosing a time schedules what is in the box, in formatted editing
and in Markdown alike, under the checks a send makes: nothing is scheduled while a file is still uploading or
has failed, or from an empty box, or as a `/command`, and the reason is said under the box with the words kept. On
success the box and its draft are emptied as a send empties them, and a toast says when — *Scheduled for
Tomorrow at 09:00* — with *View scheduled*. If the server refuses (a hundred are already waiting, the time, no
connection) the words and files stay and it is said under the box. The button is never disabled by sends waiting
for the network; scheduling needs the network itself, and says so when there is none. A reply scheduled from a
thread's box goes to that thread. Where the server does not hold messages for later there is no button.

**The Scheduled tab** of drafts and sent (D-316) is the third beside Drafts and Sent, with the count of what is
waiting, and `?tab=scheduled` opens on it. A row says where (the channel, or *in a thread*), when — *Today at
17:30*, *Tomorrow at 09:00*, then the day — the words and how many files, and for one the server could not send,
*Failed:* and why in plain words (the channel is gone, you are no longer in it, only admins post there now, the
message you replied to is gone, a file is gone, you no longer have access). Pressing a row opens its channel or
thread. **Send now** (D-324) takes the row away at once and asks the server to send it, saying *Sent in ops.*; one
the server cannot send comes back with *It couldn’t be sent:* and the reason a failed row gives, and one that was
already sent says so. **Cancel** asks the server and says *Scheduled message cancelled* with Undo, which asks for the same
message again while that is still possible and says so when it is not. **Edit** writes the words into that
place's draft — under any already there — cancels the schedule and opens the box, saying so; files are not
kept in a draft and the toast says it when there were any. A message that was sent in the meantime says *It was
already sent.* The list is read when the screen opens, when the tab opens and when the window is focused, since
the server has no push for it; it is empty with a sentence about Send later, and a failure to load has Retry.

**Who else is typing** is said quietly in the channel composer's footer, beside the hints — "Alice is
typing…", two by name, more as "Several people are typing…" — in a row that is always there, so nothing
moves when it appears (D-114). Never yourself; gone when their message arrives or after a few quiet
seconds. A reply composer shows none and announces none: typing belongs to the channel, and what is typed in a
thread never arrives in its feed (D-171). Only a member of the channel is heard typing in it.

---

## 6. Scroll and unread

The hardest problem in the product, and the subject of O-5, closed by D-199.

**Rules that hold however the feed is drawn:**

- **Anchor on read position, not on bottom.** If the user is scrolled up, incoming messages must
  not move the viewport. A "N new messages ↓" pill appears instead.
- **Stick to bottom only when already at bottom** (within 80px).
- **Opening a thread moves nothing in the feed**: it opens beside it. Inside the panel a reply
  arriving near the end keeps the end in view, and a reader further up is left where they are.
- **The unread marker** is a horizontal rule labelled "New", placed at
  `channel_members.last_read_message_id`. It persists while the channel is open — it does not
  vanish the instant the messages are seen, because it is the reader's place-holder, not a
  notification.
- **Marking read** happens when the bottom is reached with the page visible and its window focused,
  or on channel exit for the messages the person already reached. A blur cancels a pending read;
  returning to focus reads what is then in view. Never on mere render or from a visible window behind another.
- **Mark all channels read** (`Shift+Esc`, D-238) reads every channel the person is in to its newest
  message at once: the badges clear before the server answers and come back, with a toast, if it refuses;
  a toast says it was done. An answer waiting in a thread keeps its channel's badge, as below.
- **The feed reads the feed, not the threads** (D-147). Reading the channel to the bottom reads what
  the feed shows; an answer in a thread keeps waiting — on the badge, in the tab title, in the inbox —
  until its thread is open in the panel with the page in front of the person, which reads its replies
  up to the newest one the panel has. A reply that arrives after that is still waiting.
- **A link to a message opens the channel at it** (`?message=`, D-149) — from Copy link, search,
  saved items and **Go to message** in the pins panel. The feed is read **around** the message, not
  from the newest page: it is brought into view in the middle, marked in the highlight tone for a
  moment (a fade that reduced motion skips), and focused, as ↑ ↓ would focus it; a reply opens its
  thread, where the reply is brought into view, marked and focused instead. Scrolling up reads older
  history as always; scrolling down reads newer history in below **without moving the reader** and
  without the "new messages" pill, since none of it is new. Until the window reaches the newest
  message, **Jump to recent** sits where the pill would, takes the reader to the bottom (not back to
  the unread marker), and so does sending. Nothing is marked read from a window short of the
  present. A message deleted, never there, or not the person's to see is said in one sentence over
  the channel — *That message no longer exists, or you can't see it.* — and the channel opens as it
  is.

**Virtualization (O-5, D-199).** The feed is **not virtualized**: it draws a window of 50 messages and paginates on
scroll, and every page a reader scrolls back through stays mounted for as long as the channel is on screen. Measured
on 2,000 heavy messages the window switches in 52 ms against the `< 100ms` budget of `PRD.md` §5; what did not hold
was *returning* to a channel after a long read, which drew every page again (2.1 s). So a channel that leaves the
screen **keeps its newest page and no more**: coming back draws the window, and older history is read again a page at
a time as the reader scrolls to it. The scroll-anchoring rules above are unchanged by this and hold on every page that
is read.

---

## 7. Keyboard model

Every shortcut on screen is printed by one component as the keyboard prints it: ⌘ ⇧ ⌥ ⌃ ↵ on a Mac, the modifiers in
Apple's order, and Ctrl, Shift, Alt, Enter elsewhere, a cap per key (D-344). The table writes them in neutral words.

| Key | Action |
|---|---|
| `Cmd/Ctrl+K` | Command palette — the views (open questions, inbox, saved, search), channels (public ones not joined, marked so), group conversations, people, every settings page the person may open, the theme and language; and, whatever was typed, **Search messages for “…”** as its last row, so a query never ends in nothing (D-157). With an item in focus (a List row, Board card, Timeline bar or My work row, the item panel) or items chosen, its first group is that item's or those items' actions, from the item menus' one list, and in a project its fields, which no menu has: Status…, Priority…, Assignee…, Labels… and, for one item, Estimate… (D-531); an item's key typed (`KMY-7`, or `7` on its project's screen) offers Open and its actions (D-420) |
| `Cmd/Ctrl+/` | Shortcut reference |
| `Cmd/Ctrl+,` | Settings (D-146) |
| `Esc` | Close the topmost thing — the image viewer, palette, then edit, then the thread, files, pins or incident panel (focus returns to its root, or to the control that opened the panel) |
| `←` `→` | In the image viewer: the previous / next picture of the message, or of the files panel (D-159) |
| `Tab` | Into a list of messages — the feed, a thread's panel — lands on its one row: the one the keyboard was last on, or the feed's newest and the panel's root; from that row, through **its** controls (links, code, files, cards, reactions, the thread's line, then its bar) and on out of the list; `Shift+Tab` from after it comes back to the row. Other rows' controls are not Tab stops; the pointer and a screen reader's browse mode reach them as before (D-168) |
| `↑` `↓` `Home` `End` | Move message focus, in the feed and in a thread's panel |
| `T` | Open the focused message's thread in the panel, and move focus there |
| `R` | Reply to the focused message |
| `E` | Edit (own messages) |
| `F` | In a message's open More menu, where Projects runs, for a full member, on a public channel's message (never a private channel's or a direct message's): **Fikre dönüştür** (Turn into idea), saved at once; on a message that already became an idea, **Fikri aç: F-n**, and, for the person who turned it on this page, **Fikirlerden çıkar** under it, the toast's Undo with no time to beat (D-450, D-460) |
| `Cmd/Ctrl+Shift+R` | Resolve / reopen the focused thread — on its root, or anywhere in its panel |
| `Alt+↑` `Alt+↓` | Previous / next unread channel; not while a window or a panel covers the page, where the key stays the field's |
| `Shift+F10` · `ContextMenu` | On a sidebar row: its context menu, under the row (D-165) |
| `Shift+F10` · `ContextMenu` | On a message: its More menu, under it; closed, the message has the focus back (D-536) |
| `Shift+F10` · `ContextMenu` | On a focused List row, Board card, Timeline row or My work row (at a desk): the item's menu, under it; a right click opens the same menu at the pointer (D-417) |
| `Backspace` · `Esc` | In the palette's second step (Move to stage…, Move to, a field's choices): back to the item's actions, the query as it was; Esc again closes, and the focus goes back to where ⌘K was pressed (D-420) |
| `Cmd/Ctrl+Shift+D` | Toggle Deep Work — on for an hour; another while is the account menu's or the palette's |
| `Shift+Esc` | Mark all channels read — every channel of the workspace the person is in, each to its newest message; an answer waiting in a thread still waits (D-147). Anywhere in the page, the composer included, but inside a dialog or a menu, whose Escape is its own; also **Mark all channels read** in the palette and the workspace menu (D-238) |

**Projects' single keys** (design §6.34, `apps/web/src/features/projects/keys.ts`): one layer for the module, never while a
field, a menu or a dialog (the item panel excepted) has the focus, never with a modifier, never a key chat binds on a message.
The letters and the digits are **single keys** and one personal setting turns them all off, every module's included (D-453); with
it off they do nothing, no key badge is drawn, and the shortcuts sheet says so. The setting, *Single-key shortcuts* (*Tek tuşlu
kısayollar*), on by default, is the first row of Settings → Keyboard shortcuts and the first control of the shortcuts sheet (⌘/),
which opens on it; it is kept in this browser for this person (`features/shortcuts/single-keys-context.tsx`), and every layer
reads it through the one gate there, `useSingleKeys().allowed`. Off, a sheet row left with no key says *Off* (*Kapalı*); chords
(⌘K and the like), the arrows, Enter, Esc and the keys inside an open menu still work. The sheet lists Projects' keys in three groups,
going round and choosing, changing an item, and Fikirler; the group of the screen it is opened on leads, and a key that is silent
somewhere says where it works.

The row or card the keys are on is never left under the bar for the chosen ones or the toasts that wait: the view scrolls it clear of them,
and one with nothing under it to scroll by is given that much room while they stand (`ui/rows-clear.ts`). What is scrolled by hand stays where the
hand left it, the row out of sight or not, until a key moves on.

| Key | Where | What |
|---|---|---|
| `I` | A focused row or card, the open panel | Assign the item to me (a Turkish layout's `ı` too) |
| `W` `P` `A` `L` `G` | A focused row or card, the open panel | Change its status, priority, assignee, labels or estimate: the field's own picker, in its cell on a List row at a desk, else in the panel, once the panel has come in (D-531) |
| `I` `D` `1`…`9`, `W` `P` `A` `L` `G` | One of several chosen rows or cards | The same for all of them, one toast and one Undo: `D` opens the day picker at the row, `W` `P` `A` `L` open ⌘K at the field's choices and `G` at the estimate to type, with how many are chosen; Escape closes it, the focus back on the row and the rows still chosen (D-531) |
| `D` | A focused row or card, the open panel | Open the item in the panel with its due date's field open; on a List row or cell at a desk, for whoever may edit, the due date's day picker in its cell (D-448) |
| `C` | In Fikirler | New idea: the capture dialog (D-452) |
| `C` | Anywhere else in Projects | New item: the current stage's add line on a project's screen, No project's own there, and the **New item dialog** over the Overview anywhere else (Title, Project — No project to begin with —, Type, Create; ⌘/Ctrl Enter makes it and keeps the dialog open; a title closed unmade is back, with its project and type, when the dialog opens again; an item made in no project is said so in its toast). A pasted text of more than one line is refused with a reason under the field; one item per line is bulk create's (G8b) |
| `Cmd/Ctrl+Z` | Anywhere in Projects but a field, an editor, a menu or a dialog | Take back the person's last change made on this page, up to twenty, for ten minutes, one a press: the Undo of its toast, also once that toast or the screen is gone, and of a panel field or a step up or down, which have no toast. *Undone: …* says which, of many items by the same words as the change (*Undone: Moved 3 items to Waiting*); what somebody else has changed since is left and said (D-530). A chord, so *Single-key shortcuts* leaves it on |
| `1`…`9` | A focused row, card, Timeline bar or Calendar chip of a project | Set the status at that place in the project's order, said with Undo; on a Board grouped by priority, label or a field, move the card to the column at that place, a hidden one counted (D-527) |
| `1`…`9` | A focused idea's row, the review card in Fikirler | A score step: `1`–`3` Impact, `4`–`6` Effort, `7`–`9` Confidence (D-452) |
| `Y` `S` `H` | An idea's panel awaiting a decision or being changed, the review card in Fikirler | Yap, Sonra, Hayır; the reason's field opens (D-452) |
| `J` `K` | The open panel | The next / previous item in the view's order |
| `J` `→`, `K` `←`; `Enter`, `Shift+Enter`; `Esc` | The review card in Fikirler | Skip to the next idea, back to the one before (its decision there to change, written "changed the decision" in its history); in the reason, save the decision and go on, a new line; drop the open decision, then end the session for its summary (D-452) |
| `Space`, `Shift+Space`, `Shift+↑` `Shift+↓`, `Ctrl/⌘ A`, `Esc` | A List or My work row, a Board card | Choose it, choose the rows from the last one chosen, grow a range a row at a time (past headings; on the Board down the card's column), choose every row shown (in My work, of the focused section; on the Board, the card's column), let them go (D-416, D-556) |
| `Enter`, `Space`; `Shift+Enter`, `Shift+Space` | A focused List column head (↑ from the first line) | Sort the List by that column alone, again to turn it, a third time back to Manual order; with Shift, add it to the sort (up to three keys) or turn it where it stands, as Shift+click does (D-432) |
| `Shift+F10` · `ContextMenu` · `Alt+↓` (`⌥` on macOS) | A focused List column head | The column's menu, under the head: Sort ascending / descending, Add to or Flip in the sort, Remove from the sort, Filter… (D-542), Move left / right, Hide column, Width (Narrower / Wider, 32px a press, the menu staying open; Reset width; Set with the arrow keys), and on a project's field, for whoever may manage it, Edit field… and Delete field… (D-543); Escape gives the focus back to the head. Alt+↓ there is the menu's, never chat's next unread channel (D-440) |
| `←` `→`, `Shift+←` `Shift+→`; `Enter`, `Esc` | A List column head after **Width → Set with the arrow keys** | Narrow or widen the column 4px a step, 32px with Shift, within its bounds, its width shown beside its name and said; Enter keeps it (the focus leaving keeps it too), Escape puts it back (D-440) |
| `Alt+←` `Alt+→` (`⌥` on macOS) | A focused List column head but Item's | Move the column a place among the shown ones, its new place said; at either end, and on Item, why it stays is said (D-543) |
| `→`, `←` `→` `Home` `End`, `←` · `Esc` | A List item's row at a desk | Enter its cells at Item (→ on a leaf or an open branch; on a closed one → opens it first); walk them; give the focus back to the row (← on Item; Esc after the chosen rows are let go). ↑ ↓ and the page keys keep the column, a heading or an add line taking the focus itself on the way; the cell is the grid's one Tab stop, and the row's keys (I, D, W, P, A, L, G, 1…9, Space, Shift+↓, ⌘/Ctrl A, Shift+F10) work from it as from the row (D-446) |
| `Enter` · `F2` | A List item's cell | Edit it in place, for whoever may edit (D-448): the Title and the Estimate in a field; the Status and the Priority in a menu, the Assignee in the person picker, the Start and the Due date in the day picker, each opened over its cell; on a cell nobody edits here (Created by, Last edited), and for a reader, open the item in the panel |
| `Enter`; `Tab` `Shift+Tab`; `Esc` `Shift+Esc` | A List cell's field | Save, the focus back on the cell; save and edit the next or the previous editable cell, across rows (a cell chosen from takes the focus unopened, and Enter opens it); put the value back, sending nothing and marking no channel read. Every other key is the field's (Space chooses no row, Alt+↑/↓ moves none); only the page's chords go on — Alt+↑/↓ to the next unread (the words typed are saved on the way), ⌘/Ctrl K, ⌘/Ctrl /, ⌘/Ctrl , (D-448) |
| `↑` `↓` `Enter`, `1`…`9` · `1`…`4` `0`; `Tab`; `Esc` | A List cell's menu (Status · Priority) | Choose, or choose by the place its key shows (a status's place, the first nine only; Urgent to Low, None 0), the focus back on the cell; leave it for the next editable cell; close it, sending nothing, the focus back on the cell. A digit is the menu's, never the row's status (D-448) |
| typed, `↑` `↓` `Enter`; `Tab`; `Esc` | A List cell's person picker | Search (`I` is typed there, never Assign to me), walk, take the active choice (Assign to me first, Nobody last); leave it for the next editable cell; close it, sending nothing, the focus back on the cell (D-448) |
| the day picker's keys; `Esc` | A List cell's day picker (Start · Due) | As the panel's (a day, a week, a month; Enter picks); a day past the other of the pair is off and says why when picked; Escape closes it, the focus back on the cell (D-448) |
| `Tab` `Shift+Tab`; `Enter` `Space`; `Esc` | A List cell's conflict note line, asked on the cell | Move between Keep theirs (focused as it opens) and Use mine, never out of it; press the one focused; keep theirs, the focus back on the cell (D-448, D-458) |
| `↑` `↓`, `→`; `←` `→` `Home` `End`; `Enter` `Space`; `←` `Esc` | A List note line that does not ask (a conflict after the person moved on, a write said meanwhile) | Reach its row as any line; enter its buttons (Keep theirs and Use mine, or OK); walk them; press the one focused; back to its row (← on the first). The line is no Tab stop of its own: the grid keeps its one (D-446, D-458) |
| `Ctrl/⌘ Home` `Ctrl/⌘ End`, `⌘↑` `⌘↓` | A List, Board column or My work row; the List's head or totals | The first or the last row, keeping a List cell's column (D-446) |
| `↓` · `↑` `Esc` | The List's last line · its totals | Into the row of totals, at the column walked (else Item); ← → Home End walk it; back to the last line, Esc letting the column go (D-446) |
| `↑` `↓`; `Alt+↑` `Alt+↓` (`⌥` on macOS) | A column's box in the List's **Fields** | Walk the columns, the project's fields among them; move the focused column a place, the focus staying on it, said politely ("Status moved to place 3"); Item stays first (D-433, D-545). The row's grip opens Move up / Move down, a single press each |
| `Alt+↑` `Alt+↓` (`⌥` on macOS) | A focused List row, or a control in it | Move it up or down among its siblings in the manual order (design §6.28), the row keeping the focus; the row takes the chord, so chat's Previous / next unread channel is not run from there (the shortcuts sheet says each chord's scope). Also **Move up** / **Move down** in the item menu |

**Order and filters of a project's List** (D-432): *Manual order* is the default sort (absent from the address); the List sorts
by up to three keys, each breaking the ties of the one before — Due, Priority (urgent first), Start, Item (its title), Created, Status (the
project's order), Assignee and Created by (by name in the screen's language), Estimate and Last edited (newest first) — each
ascending or descending, an empty value last either way; what every key leaves tied keeps the order the items were made in, and
a sort that ends in Priority keeps its ties in manual order. **A click on a column head** sorts by it alone, again turns it, a
third time returns to Manual order; **Shift+click** adds it to the sort or turns it there (a fourth is refused: "Three sorts at
most. Remove one in Sort first"). A sorted head is drawn in ink with its arrow, and from two keys on its place as a small number;
the new order is said politely. **Sort** opens a menu on a desk (the approved F6 prototype, D-457): the first key's direction
(Ascending | Descending) and that empty values stay last, then Manual order and each key with its column's glyph, then the
project's fields; choosing a key puts it first and keeps the others after it, which are named under it. At the menu's foot, on
a desk and in a List's phone options, **Sort chain** folds open (it says whether it is open, and the menu stays): a line per key
in its place with its direction, which choosing turns, and its own Remove, the middle key's too; Add a sort (the keys the chain
does not hold); "Three sorts at most"; and on a desk "Shift+click a column head adds a sort" (D-432). The address says `sort=due` for one key in its usual direction, else
`sort=priority.desc,due.asc` (the comma written `%2C`, as in `fields`; a typed comma reads the same). The Board's columns follow
the List's first key; the Board's Sort menu and a phone's options choose one key at a time and keep the others after it; under the
chosen key its direction and each kept key's are drawn with their arrows and said with it, and Group by, Sort and Show only are
labelled groups. Filter
offers Assigned to me, Overdue and **Hide finished** (`done=hide`, also said in the summary line as "18 finished hidden · Show");
**More filters…** opens the **filter card** under Filter (D-542): a line for each condition — what it is on (Status, Assignee,
Due, Start, Priority, Labels, Type, Estimate, Created by, then the project's fields; pressing it turns the condition to another), its
values, its ✕ — all of which an item passes ("and"), and up to five groups with "or" between them, of which it passes one whole.
**Add condition** and **Add "or" group** ask for the field first, and its values open at once; every change applies at once. A group goes with
its last condition. A day is a range read on the workspace's day (past, today, this week, next week, this month, each with today's
dates beside it), before a day, a range of two days, or none. More than eight values get a field to find one by name. The head says
whether every condition or any group is to match; Hide finished holds in every group; the foot has Clear and the live count.
Conditions beside "or" groups (a link's, or a column head's) stand first, named "In every group". **Filter…** in a column's menu,
a project's field's too, opens the card on that column's condition with its values open, and the focus goes back to the head;
Last edited and Last edited by have none, nor have Labels in a project without them. A value button that counts ("+1") is described by every value. After a removal the focus is on the next
condition's ✕, else the one before's, else Add condition; Escape closes the values, then the card, back to the button. At 390 the card is as wide as
the window allows and every control 44px. Its clauses live in the address (`status=`, `assignee=`,
`priority=`, `type=`, `label=`, `due=`), counted on the Filter button, and one naming what the project no longer holds is dropped and said.
So do `start=`, `maker=`, `estimate=`, a range of days (`due=range:this_week`), `label=none` and the "or" groups (`or=`), each
counted and cleared with the rest.
A search or a filter shows what it finds inside folded stages and parents. In Manual order, ungrouped and unfiltered, a row is
**dragged** among its siblings of its kind — an item row from its grip, shown under the pointer between its box and Item
(`cursor: grab`; D-458), since a press on its cells edits or opens them (D-448); a stage's heading from anywhere on it: the rows part as it is carried — it and its open branch leave the List, its place (the
row, faint, its branch folded) stands in the gap with a 2px line in the focus colour on its top edge, the rows moving by the
layout FLIP (250 ms; under reduced motion at once, the place arriving by the 100 ms calm fade); the drop is one change said with
one Undo, Escape puts it back; otherwise the Sort menu says why. A **Board column is a neutral well** (D-418, amending D-402): its own ground inside the List rows' quieter hairline (its cards keep the firmer one), the List head's near-white in light and the page itself in dark and midnight, the hairlines parting columns and cards (`board-well`, D-463, amending D-421), the same for every
status, every well as tall as the fullest column and at least the board's view, its cards raised on it in their surface and firmer hairline, its Add item a hover tint under the pointer; its head is the
status's pill as the List's group heads draw it (glyph, name and count in the tone's tint and words; a passed work limit keeps its
solid badge in the pill, D-400), and a line of late cards and estimate; while a card is carried over a column the whole well, its
head included, takes the hue's tint inside a 2px focus-blue ring (in dark and midnight the tint stands a hair above the well, which is the
page, D-463; in light every tint, the neutral one too, stands darker than the near-white well). Its menu renames the status and gives it another of the eight tones (D-392), and an empty column says so in a
dashed place a card would take, the status's glyph over the words. A **Board column collapses** from its menu to a
44px strip in the same well, its count over the status's pill on its side, kept per person and project on the device; a click or Enter
opens it again. A **Board column is hidden in the view** (D-464) from its menu's Hide column, for everyone, and kept with
the view as its `lanes`; the Group menu's Hide empty columns (on a phone, the view options) leaves out every column the filter
gives no card, a check that keeps the menu open. While a column is hidden by name, a ghost button ends the row of columns
("2 hidden columns"), its menu showing each again or all of them; the focus goes to it when a column is hidden (to the board's Show all columns
when it was the last), and to the column shown again. A hidden column takes no drop and its cards are drawn nowhere, as filtered ones; a column a drop empties goes once
the drop is taken; every column gone says so in the board's place with Show all columns, or Show empty columns. A **Board is cut across its
columns** (D-542) by the Group menu's **Sub-group**, in a phone's Display options too: None, Stage and every grouping but Due and what the columns
are made of, a project's fields after them. The columns' heads then stand once, held at the top of the Board, and under them comes a
band per group that has a card, the group of none last, each under the List's group heading (the pill, the share done, the late ones, the
estimate and a currency's sum) and with a well per column; a band's heading is held too while its cards go by. A click on a heading, Enter,
or ← → fold and open its band, on this device; Fold every group folds them all. ↑ ↓ walk a column's cards in the band, then
the headings at its ends; ← → stay in the band. A band whose every card is in a hidden column is not drawn: the hidden columns' button is the
way back to it. On a phone an empty well is as tall as a heading. A card carried into
another band takes its value, and the column's with it, as one change with one Undo (*Moved OM-4 to Waiting in the Ayşe Yılmaz group*). Over a place that takes no
such card it shows no place and says why under itself, said politely too (*Can’t go to Depo: it has more than one label*); let go there it settles back.
A folded band takes a card on its heading, ringed, and stays folded; the card keeps its column. The Board goes on up and down under a card held at its edges. `M` carries the
focused card, or the chosen ones: the arrows hold it over the next column or band, its place there saying what Enter and Esc do or why it is
refused; Escape, a press or the focus elsewhere puts it back. The card's menu has **Move to group**, which is how touch moves it. A band's **+** opens a line under its
heading for an item that starts with the band's value. An item made at a column's
head is brought into sight in the band it lands in, which opens, and is said (*Raf montajı is in the Nobody group*). The strip is a lone control: its ring sits on it (offset 0), and the board gives its controls 2px of room so
the ring is never cut. The bulk bar
sets **Priority** too (keys 1–4, 0), hidden on a phone with Due date and Move.

`T` binds nothing. **What a change says**: a status, a stage move, a bulk change, Follow and a
new item are each said in the Projects toast once the server took them, with Undo (or Open for a new item); an Undo pressed after
somebody else changed the same field, moved the item on or deleted it takes nothing back, and a toast names the item and says so; a refusal is said in
a toast as well as beside its row; a failed request's state and toast say "Request ID" and its first nine characters, and the
state's copies the whole id. **A toast is used without leaving what covers the page** (D-494), a dialog, a sheet or a phone's item
panel: a press on it closes nothing unless its action goes somewhere (Open), a field being written in keeps the focus, Tab goes round the panel and the toasts, so a toast's Undo is reached by the keyboard, Escape
in a toast puts that toast away and gives the focus back, and a screen reader hears it. **Below 900 wide Chat's toast is one press**
(D-494): the title and why, a line each, cut with an ellipsis; anywhere on it opens the conversation, and a
name the title says is not said again. On a phone its Close and a toast's action take 44 by 44. **A toast never lies over what stands at the foot** (D-490): it stands 8 over a bar for chosen items
or an idea panel's foot, and on a narrow window over a phone's sheet and Chat's composer too, Chat's toasts as Projects'; where both
show at once there, Projects' stand over Chat's, and in a low window what is drawn stays and the
next wait their turn, but for an error, of which a stack shows three at most; the same error with no action said again is the one toast, its time begun again (D-494). Wherever a toast makes way for a newer one, the one with the focus or under a held pointer stays and the next oldest goes; one that goes for any reason with the focus in it gives the focus back where it came from, or with that place gone to what had it in the layers under, as a closing window does, never to the page. A sheet that leaves less than 240 over it has them over its row of buttons, and slides so that
the field with the focus is never under one.

**What comes late takes the focus only from where it was left** (`ui/focus-home.ts`): a closing dialog (`ui/dialog.tsx`, and Projects'
`work-dialog.tsx`) gives it back to its opener or where its caller says (a place that takes no focus, hidden or inert, counts as gone), a message box whose editor has just loaded takes it, and New channel's Name takes it as
the name is refused, only while the person has not gone on to something else. New item and the image viewer, drawn by themselves, give it back whenever they close. **A window that closes never leaves it on the page's body**: where what opened it has gone with what it was part of (a picker the command palette took the focus from, a context menu), it goes to what had the focus in the layer under it (a picker, a menu, a window, a panel and the page are one each, however far a person walks in them), to what holds that where it has gone too, and with all of it gone to what covers the page, or else to the page itself; never to the page under what covers it. A toast that goes with the focus in it follows the same rule. A closed item panel stops steering it to another row once the view changes, the pointer is pressed or a key that moves or acts (not Shift or another modifier alone), and the view takes it where nothing holds it. On a phone a navigation leaves it on the page (#697), however late
the message box comes; the exceptions are a channel just made and an item gone to by its own address (a toast's Open), whose panel's title keeps it.

Focus is **always visible** — a 2px ring, never `outline: none`. This is a keyboard-first
product; an invisible focus ring is a broken product, not a style choice. (`PRD.md` §5) The ring is the
`focus-ring` colour, one in every module (D-470: light `#2563eb`, dark and midnight `#6f8fe8`), from its first frame: the colour is set on every element, so switching the
ring on changes only its style and width and never fades it in from the text's own colour
(`apps/web/e2e/focus.e2e.ts` holds it). A **tip** opens on keyboard focus and on the pointer's hover, never on focus the
keyboard did not bring — a screen placing it, a touch (`:focus-visible` tells them apart): a tip opened then stayed over the
content beside it and named a key on a phone.

**Chat's places to type** (D-467): the composer and a message's editor draw no glow; focused, the edge turns `focus-ring` and
is 2px, drawn over the hairline from inside (`outline-offset: -2px`), so nothing moves. The composer's card draws it for the
box inside it, as long as focus is anywhere in the card, by the pointer or the keyboard. Under forced colours it is the
system's `Highlight`.

**How focus is drawn** (owner, 2026-12-01, for Projects; every module since D-476), set once in `apps/web/src/index.css`,
never by a component:

- **What is pressed** — buttons, links, tabs, segmented switches, checkboxes, chips — shows a crisp solid 2px outline
  sitting on it (no gap, `outline-offset: 0`), following its own corners, in `work-focus` (light `#2563eb`, dark
  `#6f8fe8`, each at least 3:1 on its surface), only for the keyboard (`:focus-visible`; after a click or a touch, none).
  Never a blur, a soft spread or a glow shadow. What is one of many in a list — rows, menu items, cells, options, legend
  rows, and the navigation column's rows (a page, a project, a fold) — draws it 2px inward,
  where outside it would land on a neighbour or be cut.
- **The shell's lone controls are not rows** (owner, 2026-12-04): every place on the rail (the products' doors, the places,
  the account), everything in the sidebar's head band (the workspace's name and its switch, Hide sidebar or Close
  navigation, New item, chat's Sidebar options) and an icon or a lone button among the column's rows (a section's add,
  Retry, Show more) draw the ring on themselves, offset 0, as every standalone control does. In Chat, a row of the sidebar's
  lists and a control in the composer's card are packed and draw it 2px inward; a panel beside the conversation is not a
  packed column, so its controls draw it on themselves (D-476).
- The tests hold the exact value per kind, 0 or −2px, never merely "not outside": `left-menu.e2e.ts` classes each stop of the
  rail, the head band and the list, at 1440, 1280 and in the phone drawer, by what it is and not by the rule that draws
  it, and `focus.e2e.ts` holds the rail and head band at 0 in Chat with a channel's row at −2px.
- **Room for the ring** (owner, 2026-12-03): the ring stays on the control and is never moved inward to escape a box that
  clips. A control the keyboard scrolls into view stops 8px short of its scroller's top or bottom (`scroll-margin-block`: the
  page, a dialog's body); a box that clips while not scrolled — a sideways row of chips, a line clipped for its ellipsis —
  gives its controls 2px of room inside its edge (padding, cancelled by a negative margin so nothing moves), as the heading of
  a conversation does for the name in it (`focus.e2e.ts` holds that ring whole).
- **A place to type** — inputs, textareas, selects, search fields, contenteditable, the comment box — draws no outer ring:
  its own border turns `work-focus` and an inset of one more pixel thickens it (1px at rest, 2px focused), so nothing
  shifts. A borderless field (an item's title, the inline add line) draws a 2px inset edge instead. An invalid field
  does the same in the error red. The `shadow-*-focus` tokens are these inset edges, with no blur.
- **Forced colours**: shadows are not drawn there, so a focused field takes a real 2px `Highlight` outline, inset.

`apps/web/e2e/projects-focus.e2e.ts` holds it in light and dark: the outline on keyboard focus and none after a click,
the field's border and its unblurred inset edge, 3:1 for both, a filled button's ring on it with no gap
and the toolbar's one height. `whole-rings.e2e.ts` walks the Overview and its export dialog with Tab at 1440, 1280 and 390,
`keyboard-rings-table.e2e.ts` its Table, and they fail when any box that clips cuts a ring.

A filled control — the primary, a destructive button, a checked checkbox, a status bar's segment, a calendar day — takes
the outline on it too, with no gap (owner, 2026-12-03: "on the control, no gap, and never spilling onto a neighbour or
clipped"; the one-pixel gap of polish v5.2 is gone). Inside the dark toast the line is `focus-on-inverse`, the light blue that reads on it.
A checked box and a chosen radio button (`ui/checkbox.tsx`) take `focus-on-fill` in every module, on the box with no gap. So
do Chat's, Settings', the sign-in's and the setup's filled buttons, which keep their resting fill while it shows (D-380,
D-476); the composer's Send, packed in its card, draws it inward over its fill. `focus.e2e.ts` holds Send's to 3:1 on its fill
and a checked box's on its fill and on the ground around it.

A button that cannot be pressed (`disabled`, `busy`, Send with nothing to send) does not answer the pointer: hovered or held it
looks as it does at rest, in every module (`unavailable-buttons.e2e.ts`). The skip link opens over the workspace's tile, so it
lies on a plate of its own and its ring is drawn on the plate.

**Projects' finish** (polish v5.2, approved by the owner 2026-12-01; the archive's `v5.2-20261201-2307.html` and
`polish-spec-20261201-1945.md`), in the tokens and nowhere else:

- **Lines in three tiers**, translucent ink a step firmer: a row's divider (`table-divider`), a surface's or a field's edge
  (`table-border`, a step firmer under the pointer, `edge-strong`), and a secondary button's edge (`button-edge`, soft, of the
  containers' family, D-400; a field's sides are `field-edge`, shared with chat, over its 3:1 bottom, `field-edge-bottom`). A
  chosen row (`table-selected`) differs from the pointer's (`table-hover`) by hue and by step; the current place in the
  left menu is `nav-selected` in semibold and the navigation's edges are `nav-border`, as in chat: the rail and the sidebar
  are one navigation family in every module (D-437, which retires the four `work-nav-*` tones of D-390).
- **Pills** are a richer tint with a 1px inner edge in their hue (`inset-ring` with `pill-*-edge`, D-390), a shape and not a stain; under the pointer the edge turns to a share of their words' colour (`shadow-pill-hover`).
  A bar's empty part is `progress-track`.
- **One type ladder**: 12 for captions (keys, counts, card lines), 13 for labels and column values, 14 for body and rows;
  an item panel's section heading is 14/600. No half pixel outside a glyph's initials.
- **Buttons are one height each**, chosen, never two classes for the stylesheet to settle: a page head's primary 36, a
  toolbar's 32 (its primary too), a dialog's footer 36 for both, a small one 28, and 40 on a phone, where an icon button is
  44. A dialog of Chat's has at most one primary, and what removes something there is quiet on its row and solid red in the
  question it asks; Cancel in a dialog's foot is the bordered secondary everywhere (D-501). A disabled primary is grey like every other disabled tier (`disabled-bg`, `disabled-ink`, the words kept legible); this reverses the G0a audit's light-tone decision B7a on 2026-12-05 (owner), since the light tone read as enabled.
- **Glyphs** draw a 1.75 line at 14–20px and 2 at 12 (`stroke-work-icon`, `stroke-work-icon-sm`); chat keeps 1.5.
  Icons come in three sizes on the 4px grid (D-387): 12 beside a caption (`size-icon-sm`), 16 beside a control's or a
  row's words and a row's default (`size-icon-compact`, `size-icon-md`) and 20 beside a title (`size-icon-lg`). The
  approved design's small icon (`.i-sm`, 2026-11-30) was 14: the chevron after the workspace's name heading the sidebar,
  the work glyphs' and the status marks' small size. It is the scale's 16 since step 5, still named `size-icon-compact`;
  `tokens.e2e.ts` checks the sidebar's first icon against the tokens' scale as the page computes it.
- **Depth**: crisp contact shadows (`shadow-control`, `shadow-primary`, `shadow-work-card`, `shadow-work-segment`), and in
  the dark theme a hairline of light along a raised surface's top edge. A shadow is drawn beside a ring on the same element,
  never over it: a Board card shows its hairline, the open card its blue ring and a refused card its red one (D-419).
- **Targets**: nothing smaller than 24 takes a press smaller than 24 at a desk — a row's checkbox presses at 26, a chevron
  at 28, a crumb at 28, a toast's action at 32 — by a pseudo-element, so nothing moves.
- **Light words keep their weight**: in the light theme the Projects surfaces draw with the system's own smoothing
  (`work-surface`); light on dark stays thin.
- **An empty project** offers its search and its empty state's one New item, nothing to filter, group or sort.

**Projects' buttons** (buttons v1, option A "calm fill", chosen by the owner 2026-12-04; D-380):

- **The primary** is a calm fill a step deeper than the accent (`primary`), its words at 500 like every tier, a control's
  corners at every height and a crisp inner edge for a shadow, no gloss. A filled button's keyboard ring is
  `focus-on-fill` (ink in light, near-white in dark), on it with no gap, so it shows on the fill and on the page; the blue ring
  vanished on the blue fill. While it shows, the button keeps its resting fill when hovered or held (both parts of a split
  too), since the light ring is under 3:1 on the darker hover and press tones; a press still sinks it. The Overview's New project sits at the head row's control height, beside Export. A disabled
  primary is grey (owner, 2026-12-05).
- **A button that waits on the server** (Create, Save) shows its own cycle and never moves the focus: nothing for a short
  grace, then a turning ring and *Creating…* only if the answer is slow, held long enough not to flicker; then solid green
  *Created* for a moment, or *Try again* in the red tint, its reason said where the screen says it. While it works it is
  busy and not pressable, but still focusable; a second press asks nothing twice. Its name is always its words at rest, and
  a polite line says *Creating…* once it shows, then *Created* or the failure, each once; where a toast says the work was
  made, *Created* is the toast's alone. It never changes width. In a dialog or form that ends on success the green holds
  for a moment (600 ms, shorter under reduced motion) before it closes or the route changes, so *Created* is read; Escape and
  Cancel still close at once. Under reduced motion its words cross in the calm fade and
  the ring stands still. A button that only opens something (New item, New project) only sinks as it is pressed.
- **New item is a split** where a project offers two kinds or more: the main part keeps its plus and opens the New item
  dialog in full on the default kind (D-385), named in its tooltip and description, and the chevron's menu offers every kind
  with its digit and opens the dialog on it. A choice becomes the default for that person in that project, kept in this
  browser; C and the palette open the quick add row on it. The split is one Tab stop, the arrows move between its
  parts, Alt+↓ opens the menu, and each part draws its own ring above its neighbour. A project with one kind keeps the plain
  button, unless it has item templates. The sidebar's New item is a plus.
- **New item loses nothing that was written in it** (D-520) but by Cancel (D-549): closed any other way, it opens again with its words and the line that says so under
  Title; Clear empties the words and leaves the choices. Closed while Create waits, it holds what was sent until the answer, and
  after it only what was written since. A title refused while the next was typed is said by name and comes back after that one,
  with its own choices and a line that it was not added. Changed after a lost answer, the item made then is opened, and changed
  words stay a draft.
- **New item starts from a template** where the project keeps any (D-516): its menu lists them under the kinds, in a part that
  scrolls by itself so the kinds stay in sight, and the dialog's head offers the same list with *No template*. Each says how
  many sub-items it makes, and a letter finds one. The choice fills the dialog, said politely; what it brings that the dialog has
  no field for stands right under the title, in sight before Create on a phone too. Another choice, or none, replaces only what
  the person has not written, and never where the item goes. It is no default for the next time: closed with nothing written, the
  dialog keeps no draft. What it shows is what is made, the type and the status too. Create pressed again after a lost answer makes
  nothing twice; where the first press had made it and the person has written on since, that is said, the item is opened, and the
  newer words are New item's draft.
- **A project's Item templates… window** (D-516) lists them in the project's order, each with *Use*. Who may change them has a menu
  on each: Edit, Replace with an item, Move up and Move down (⌥↑ and ⌥↓ on the row, the new place said politely), Delete, asked
  first. One being edited takes the list's place in the same window, with a way back to all of them; what is
  written there and not saved comes back with the template, however it was left (D-520). A replacement shows what goes and what
  comes before it is sent. What somebody else changed meanwhile is said and shown, only what this person changed is sent, and
  nothing is written over what they have not seen. A title written for a sub-item goes back to that sub-item alone: where another
  stands in its place, it is shown as words and not saved. A save whose answer was lost is not somebody else's change. While they
  write on, the answer to a save does not put the list over the form; the way back goes to the template's row. A template that has
  a start day shows it beside the due day.
- **An item's Repeat window** (D-521), from *Repeat…* in its menu or, on one that repeats, from the *Repeats* line of its page. The form is
  a sentence: every so many days, weeks or months, on which weekdays or which day of the month, and the last day. Under it the same in
  words with the next three days ("Every month on the 31st, or on the last day of a shorter month"), said politely as it changes; a new
  rhythm that passes over a day names it. Then what is made: whom it is given to, when it is due, what comes along, that it is a copy
  kept as it was, and that the next is made though the last is open. Pause, Resume and *Delete repeat*, asked first, are done at once and
  leave what is typed as it is. Paused, ended, or not made the last time with the reason and what to do, is said at the top. A member who
  may not change it reads all of it with who may; a guest and an archived project have no way in. Set pressed again after a lost answer
  makes no second one. Somebody else's change is shown before it is replaced; what is not saved comes back unless it was cancelled (D-520).
- **A project's Repeating items… window** (D-521), from the project's own menu, lists them all, the oldest first, and needs none of their
  items: one goes on when its item is finished, moved or deleted. Each says how often and when next, or that it is paused or ended, its
  last day where it has one, whom it is given to, who set it, what is left out, and why it could not be made with what to do; one further down than is in sight is
  counted over the list too. Who may change one has a menu on it: Edit, Replace with an item, Pause or Resume, Delete, asked first.
  Edit takes the list's place in the same window, with a way back to the row. A replacement shows what goes and what comes, the place
  too; its days stay. An item that holds others is offered to the lead, an owner and an admin alone. Somebody else's other days
  stand in no replacement's way; another copy is shown first. What comes is the item as it is now, not as the page last
  read it. Where the row goes, the focus goes to the window's name. A guest
  and an archived project have no way in.
- **An item's Remind me window** (D-522), from *Remind me…* in its menu or, once there is one, from the *Reminder* line of its page, which
  says the soonest and how many more. It offers tomorrow and next Monday at nine where the person is, and the due date and one day, two days
  or a week before it at nine in the workspace, each with its date and only while it is ahead and not set; *Another day and time* opens a day
  and a time. The first is chosen and has the focus, so Enter sets it. Under them it says that nobody else is reminded, and that nothing is
  told if the item is finished, in the trash or in an archived project by then. The reminders there are stand over them, each with Remove,
  done at once, and one that rests says why. With the most an item may have, on a finished item or in an archived project nothing is offered
  and the reason is said; those there are can still be removed. A guest has it too. Set pressed again after a lost answer makes no second one.
  What was chosen and left is not kept (D-520): it is one press to choose again. Where the workspace's clocks are not the person's, it says
  at what time there those by the due date come, since "on the due date" may be the day before for them. The line says what the server last
  said: it is asked again after each answered change of the item, as the person's day turns, as the page is looked at again and as one is told.
- **The window of all the person's reminders on items** (D-522), *Your reminders*, opened from My work's head and on a phone from beside its
  search. The soonest first: each row has the item, whose title opens it, when it comes with what was asked for, the project, and Remove, done
  at once. One with no moment to come stands last and says what it waits for. *Finished items* has those on finished, archived and binned
  items: none of them comes while the item stays so, and they count towards what a person may keep. One in the trash has no title and opens
  nothing. A row removed gives the focus to the Remove of the row in its place, the last to the window's name; a person who has gone on
  meanwhile, to the other list say, keeps theirs. A removal refused is said by its row, or over the list where that row is not in it. It is
  read as it is opened, never drawn from before; one that could not be read again says that it may be old, with Retry. At 200 listed it says
  that others come in as some are removed. Remind me from a row follows the item, and closes where that leaves My work.
- **A dialog whose buttons stay at its foot** keeps what the keyboard reaches clear of them, by the foot's own height. A
  pointer's press moves nothing.
- **A button whose menu is open stays pressed** (filter, group, sort, a view's chevron, the more button): the pressed grey,
  a step past the hover's, with its words in ink, read from `aria-expanded`. It stays apart from the disabled grey by its ink
  and its edge, which a disabled button drops.
- **The List’s add line is a draft settled by leaving it** (D-383): Enter adds and keeps the line open for the next, a click
  elsewhere adds what was typed and closes it (or just closes it when nothing was), Escape adds nothing. A title that
  cannot be sent keeps the line open with its reason; one the server refuses comes back to the line, even if another add
  line was opened meanwhile. Tab out of an empty line gives the focus to its row. While its field holds the focus or its
  title is on its way, a line is marked `data-draft-row`, so a click on empty canvas settles the draft and does not also
  close the item panel; a refused line the focus has left keeps its title but not the mark.
- **Every List row shows its checkbox at rest**, the row open in the panel too (not on a phone), and its quick actions start
  with a quick add for one who may edit: under the row where something can go under it, beside it at the deepest level (the
  tree only, not a grouped List, never under a closed stage).
- **A List row reads title first** (D-458): an open item's title 14/500 in the primary ink, a done one 14/400 in the
  tertiary; every other cell 13/400 in the secondary ink. Its one capsule is the status: priority is its bars and its word
  (urgent, the red square and its word), a label its dot and name, Blocked the lock in red beside the title (its word on a
  phone's line and to a screen reader), Blocks its glyph and count. **An empty cell is blank** in every column: where the
  person may fill it, its hint ("Pick a date", "Assign", "Set priority", "Add a label", "Add") shows under the pointer and
  on the cell's keyboard focus; a screen reader hears what it lacks ("No due date", "Nobody", "No priority"…). A late day
  wears the clock beside its red.
- **On a phone a List row is a card on one edge** (D-458): the title 15/20, at two lines at most (one in a windowed List),
  and under it one line of the status pill, Blocked's and Blocks' words, the due day, the face, the priority and the first
  label, the last cut with an ellipsis; where the line is crowded the priority shows its mark alone. No key is shown (a screen reader still hears it first), and title and line start
  16 in from the frame, unless some row of the List opens, when every row keeps the chevron's room and starts where its
  44 px press ends, clear of the status pill below the title.
- **Under the pointer a List row is calm** (D-458): a cell that edits in place shows one rounded well in the table's surface
  under its words (no outline; a 1px system line in forced colours), and the row's quick actions stand inline just past its
  title's words where the cell has room, else at the end of its title cell over the title faded into the row's own fill (its
  blue when chosen), with no card or shadow. They stay
  pointer-only; the keyboard reaches the same actions in the row's menu. On a screen of nothing but touch, wider than a
  phone's, there is no pointer to show them: each row draws its menu's button alone, in room of its own after the title. A chosen row is `table-selected`,
  `table-selected-hover` under the pointer.
- **On a phone a held List row is chosen** (D-415): half a second (a finger, or a mouse's main button) chooses it without opening it. A drift (a scroll), an early
  lift (a tap, which opens the item) or a press on the row's own control does not. While any row is chosen, a tap chooses
  another or lets it go, on its status pill too, the boxes are drawn before the title, and the bar is the sheet along the foot, its Clear
  ending it. At rest the boxes stay out of sight but a screen reader still reaches them.
- **The List's rows follow the view's density** (D-436, amends D-394): compact 32, **comfortable 40, the default**, spacious
  48 (a phone's are 64 at every density); three keys in the toolbar and in Fields' Rows line, drawn as four, three and two
  lines. It is the view's state (`density=` in the address, comfortable left out), so Modified says it, a saved view keeps it
  and a view saved before it opens at 40; the Board's cards read the same field (D-394). The device's setting is the
  Overview's alone; the first standard List shown after the release takes it once (a device Comfortable, the old 48, becomes
  Spacious, a Compact stays) and the List never reads it again. A stage's or group's heading has 24 above it when compact, 32
  otherwise.
- **The segmented switches slide**: the density switches and the Overview's Dashboard | Table move one raised key to the
  chosen segment (transform only, from where it is drawn), put in place at once under reduced motion. A view tab's line
  slides as it did.
- **Fields** (after Sort; D-433, D-545) is a popover of the List's columns and the project's fields together, in the view's
  order: the shown ones first, Item locked at the top, the hidden ones below (Start, Labels, Created by, Last edited by and Last
  edited until a view shows them). A shown one has a box, a grip and its width (↺ puts a changed one back) and moves by a drag,
  by Alt+↑ and Alt+↓ or from its grip's menu (Move up, Move down); a field has its Edit and Delete menu for who may manage
  fields, and Add field with the count of the eight stands under the columns. The "+" at the head row's end, where columns are
  hidden, offers them first and then New field. Show the default fields puts back the standard List; the **Rows** line holds the density, and below a desk's width the
  toolbar's density switch moves there and the button is its glyph and count. The choice is the view's state (`cols=` and
  `w=` in the address; an old `fields=` link still opens), so Modified says it and a saved view keeps its columns, their order
  and widths. A List view saved before Start and Estimate existed opens as it always did, without them, until someone shows them. Start and Estimate are read-only: a day as Due writes it, and the estimate's words at the column's end edge. A grouped List's
  headings say beside their count the share done (not under a status), how many items are late and their estimate.
- **Grouping, folds and totals** (D-445). Group: Stage (the plan), Status, Assignee, Priority (Urgent, High, Medium, Low, No
  priority) and Due date (Overdue, Today, This week, Next week, Later, Earlier, No due date — by the workspace's day, a week
  Monday to Sunday; finished work whose day has passed is Earlier, never Overdue). At a desk every stage and group heading is a
  white row 48 px tall at every density (D-458; the grey shelf and the `edge-strong` rule over it are gone),
  parted from the rows by their hairline and holding a chevron and the group's pill (28 px, its hue, its count inside); then,
  16 px apart in the tertiary ink, in a stage heading's order, a 48 px bar of the share done (64 px under a stage; full is
  green), the late count in red and the estimate — none of the share under Status, only the pill under Due. A click on a heading, Enter, or
  ← → fold and open it (→ on an open one goes to its first item, ← on an item at its top goes back up; a heading has no cells,
  so this → stays, not the tree grid's, D-446); the folds are this
  device's, per person, project and grouping, and **Fold every group / Open every group** in the Group menu fold them all (the
  plan's stages and its loose items too). A project that holds its stages alone has no group to draw: one line stands in the
  rows' place, *No items to group yet.* and New item (a guest reads the words alone), its heads and totals kept (#1984).
  Grouping is said politely with its count of groups; a fold too. A second grouping cuts each group into sub-groups (D-542): a
  heading 36 px tall at every density, 24 px in, its mark, its name in the ink with no pill and its count, then the group's own words
  over the sub-group's items (no share done under a status, no late count under a due group), its items 24 px further in. ← on a
  folded sub-group goes to its group, → on an open group to its first sub-group; a sub-group folds under its own group alone, and
  Fold every group folds both levels. A screen reader hears a group at level 1, a sub-group at 2 and an item at 3, each with its place in
  its set. It is chosen in the Group menu's **Sub-group**, whose menu has None, Stage and every grouping the List is not grouped by already,
  the project's fields after them; a phone has it in Display options. The item says what is chosen, and is not there while
  nothing groups the List (a Board always has it, its columns being the first level). The button says *Group Status +1*, its tip both names, and the choice is said politely (*Grouped by Status,
  then Assignee. 3 groups*). Another first grouping keeps the second; the second chosen as the first, or Stage, lets it go. It is in the
  address (`subgroup=`), kept by a saved view and brought back by Reset; an address or a view that names the same grouping twice opens by one
  level. While rows scroll, both headings are held. On a phone items are not indented. While a group's rows
  scroll under the column heads, a copy of its heading is held there (hidden from a screen reader, out of the tab order, its
  chevron folding by pointer); the real heading row stays in its place for the keys. Under the rows, sticky at the frame's foot,
  a row of **totals** of the work shown, folded or not, in the cells' voice (13/400, the secondary ink; D-458): items shown,
  the share done, people, late (in red), the estimate; under each of the project's fields (D-457, F8) the calculation the view
  keeps for it: a number field Sum, Average, Min or Max, in the field's format and the language; every other kind the count
  of Filled or Empty items (an option deleted since counts as empty, a checkbox is filled when ticked); a currency field's sum
  where the view says nothing, every other field nothing. The calculation is over the same work as the other totals: the
  rows the filter and the search leave, folded or not, stages left out. Every column past Item takes one too (D-542): the
  estimate Sum (where the view says nothing), Average, Min, Max, Filled or Empty, every other column Filled or Empty, and
  Status, Assignee and Due keep their own words above (Share done, People, Late) as the first choice. An item with no value
  counts in no sum, average, least or greatest, and where none holds one the cell says no value (a dash). The cell is a
  button opening a menu above it, headed by the column's name (None, then the column's calculations, each with its number,
  the one in use ticked); its name says the column and what it shows, an empty one hints Calculate on hover and focus alone,
  and a choice is said politely and kept with the view (`calc=` in the address, `calcs` when saved; Reset takes it back).
  A grouped List's headings say the calculations the foot shows after their words of today, each over the group's own items
  ("Budget TRY 598,000", "Estimate Average 8h"); the estimate's sum is not said twice. No amount is ever cut: in a
  heading a calculation that does not fit beside the group's name and words falls away whole, the last first; the first one stays
  for as long as its amount fits, its column's name giving way with an ellipsis, and a column too narrow for its foot's number draws "…" there; the heading's and the
  cell's names, and the menu, still say them. The chosen
  rows' bar stands above it. ↓ from the last line reaches the totals as ↑ from the first reaches the head (D-446), and goes
  no further: a menu there opens with Enter or Space. Home, End and the jumps stay among the rows. A phone keeps its
  headings as they were and draws no totals.
- **An item's cells take the focus** (D-446, the APG tree grid). At a desk → on a leaf or an open branch enters its Item cell
  (on a closed branch it opens it first, as before), ← → Home End walk the row's cells (not the box: Space chooses from any
  cell), ← on Item and Escape give the focus back to the row. ↑ ↓ and the page keys keep the column; a heading or an add line on
  the way takes the focus itself and the column waits for the next item. The focused cell is the grid's one Tab stop; a click
  still focuses the row. The row's keys work from its cells; Enter or F2 edits the cell (below), else opens the item. The row's
  quick actions show on the row's own focus, not a cell's. A row the keys stand on that leaves the view (a filter, Hide
  finished) hands the focus to the line beside it in the same column, and says politely that it no longer matches the filters.
  An item row draws its ring on a layer above its cells and the pinned columns, 2px inward (#1944). A phone's rows have no cells.
- **The Title and the Estimate are edited in place** (D-448, for whoever may edit; a reader's cells are read-only and open the
  panel). F2 or Enter on the cell, a click on the estimate (which shows a well under the pointer, D-458) or a double-click on the
  title (whose single click still opens the panel, so the panel opens beside the edit) starts it; there is no type-to-edit. The
  title's field lies over the title from where it starts, its glyph and key left in sight, on the editing fill with keycaps
  under it (Enter saves · Esc cancels · Tab saves and moves on); trimmed, 1–200 characters, its reason said beside it as it is typed, and
  Enter keeps it open on a reason. The estimate's field is a 200px card under its cell ("Like 2h, 90m or 1:30. Up to 999h";
  empty clears it). Enter saves, Tab saves and moves on, Escape cancels; a title left by a click elsewhere saves (an invalid
  one is put back with "Title of OM-12 not saved"). **So is every card a value is typed in** (D-549): the estimate's and a field's number,
  text, link or e-mail address, here and in the item panel. A press outside, by any button, or the focus taken by what a page chord
  opens (⌘K) saves it, or puts back what cannot be read and says it was not saved; Escape alone puts it back unsaid. The palette's Escape gives the focus back to the cell. A save
  is painted at once and said in a toast with Undo ("Title of OM-12 set to “…”"); one the network never carried puts the cell
  back and says so once, in a toast with **Try again**.
- **The Status, the Priority, the Assignee, the Start and the Due date are chosen in place** (D-448, plan PR 9a, for whoever
  may edit; a stage's heading is not edited here, the panel edits it). Enter, F2 or a click on the cell (a frame and the
  pointer's hand under it) opens its editor over the cell, drawn as the panel draws it: the Status pill's own menu (the first
  nine statuses with their digit), Priority's menu (1 Urgent to 4 Low, 0 None), the person picker with its search focused
  (Assign to me first, everyone else by name, a former holder named and no choice, Nobody last), the day picker (Today,
  Tomorrow, Next week, No date, the month; a start no later than the due date, the days past the other of the pair off, and a
  press on one says why: "Starts Nov 18: days before it can't be chosen"). D on a row or a cell opens the due date's picker
  in its cell; the panel keeps its own D. The cell holds the editing fill and edge while it is open. A choice is painted at
  once and sent against the item as it was when the editor opened (#1980), so a write that landed meanwhile refuses it rather
  than being overwritten; a status goes as every move does (D-378's refusal and Finish anyway, D-396's limit), an assignee as
  every assignment, the others said in a toast with Undo ("Priority of OM-12 set to Urgent") or, unsent, with **Try again**.
  Escape sends nothing, nor does a press outside (but for a day typed into the day picker's field, picked as the panel's is);
  the focus goes back to the cell after a choice or Escape.
- **A cell's menu opens under its cell, on the value the item has** (D-458, #2025). The Status and the Priority menus, from
  the cell's keys, a click beside the pill or the pill's own press, open 4 px under the whole cell, their edge on the cell's
  (above it, by the same 4 px, where the row is too low), so the cell's ring stays whole. The focus lands on the chosen
  choice, so ↓ and ↑ step from it. Every choice keeps its digit beside the check, drawn as a keycap (a hairline edge, no
  fill) and said as its `aria-keyshortcuts`. Each is named by its column's title, "Status" ("Durum") and "Priority"
  ("Öncelik"), never by the item; the pill keeps its own name ("Status of {title}: {status}"). A phone's row, which has no
  cells, keeps the pill's menu as it was.
- **A cell's change that meets another's write to the same field is decided on a note line under the row** (D-448, D-458
  point 12). The line is a card in the table head's surface starting on the item's key, an amber alert before its words,
  never cut: "Ayşe Yılmaz changed the priority to Urgent while you were editing." · "Your change to Low wasn't saved."
  ("Ayşe Yılmaz siz düzenlerken önceliği Acil olarak değiştirdi." · "Seçtiğiniz Düşük kaydedilmedi."), the name and the
  values in 500 ink, with **Keep theirs** ("Onunki kalsın", a ghost, focused) and **Use mine** ("Benimkini kullan", a
  secondary); no ×, no red. While the cell itself still has the focus the line is a dialog (`role="alertdialog"`): Tab stays
  between the two; Keep theirs or Escape keeps theirs, the focus back on the cell; a press or the focus outside keeps theirs
  and leaves the focus where it went, a press once it is let go, so the rows below stay put under the pointer until its
  click has landed. Use mine sends the person's value again against their write, guarded by it (a write
  landing meanwhile is asked about afresh). Moved on, the same line is said once (`role="alert"`, no toast as well) and
  takes no focus; it is no Tab stop either: ↓ reaches its row, → its buttons (D-446). The row not drawn (folded, scrolled
  away), a toast says it with Use mine. The rows below move down as the line appears and up as it is answered, never on a
  timer. Their write to another field
  is no conflict: the person's change is sent again at once and the same note line, an info glyph before it and one
  **OK** ("Tamam"), names theirs ("Ayşe Yılmaz changed the due date while you were editing. Showing theirs."), whole, not
  beside the title; on the List it stays until OK or the row's next change, and choosing another view clears it (#2026).
  A write the person made
  themselves elsewhere is asked about the same way and never said as someone else's: "While you were editing, the priority
  changed to Urgent." ("Siz düzenlerken öncelik Acil olarak değişti."), with **Leave it** ("Öyle kalsın") for Keep theirs. **Try again** after a change the network
  never answered reads the item first: one that already holds the value (the answer was lost, not the change) counts as
  saved and nothing is sent twice.
- **Labels** (D-439, plan PR 12). A Labels column, hidden until shown from Fields, 120 px (96–360); shown, Item's default
  minimum is 312 px. Its cell draws the labels its width holds (the label's tone as a dot, its name, no chip's edge: D-458),
  then "+N" ("and N more labels" to a screen reader), every name in its title. Enter, F2 or a click opens the labels editor over
  the cell, for whoever may edit: a search focused, the project's labels ticked many at once in the order ticked (the first
  marked "Sets the group" when more are ticked), and, for a name it does not find, **Create label “…”**, made and ticked at
  once. Names are matched as the server compares them ("IZMIR" finds İzmir). At ten ticked the rest are off, said under the
  list; a taken name, a full project (100) and a name over 40 are said there too. **Done** (Mod+Enter) or Tab saves the whole
  list once, nothing sent when it is unchanged; Escape sends nothing. The change is said in a toast with Undo ("Labels of
  OM-12 set to İzmir, Acil") and meets another's write as the other cells do. Group: **Label** puts each item under its first
  label, the project's order, No label last. The filter card offers the labels and No label; an item is kept if it
  wears any chosen (`label=`). A view saved before Labels keeps it hidden. A phone's second line shows the first label while
  the view shows Labels.
- **Labels managed** (D-528). **Manage labels…**, the picker's last row while nothing is typed, in the Labels column's menu and in
  a label's column on the Board, opens the **Labels** dialog for the project's lead, an owner or an admin; nobody else is
  offered it. A line a label: its grip (or Alt+↑ ↓, or its **Move up** and **Move down** buttons, off at an end; the focus
  stays with the move), its colour of the eight, its name, and ✕, which asks first where items
  wear it, with how many; Add label under them. One Save sends it all, and nothing before; closed any way but Cancel, the
  dialog opens again as it was left. A name another label has is said under its line, a refusal above the buttons, and what
  somebody else changed meanwhile before anything is sent. **The item panel's Labels row**, after Priority, at the desk and on
  a phone, shows the labels in the item's order ("No labels") and opens the same picker; a guest reads it.
- The List's tree and the Overview's table sit in one soft frame (`table-border`, a card's corners) on the page's ground. The
  List's frame and My work's are as tall as what they hold, never taller than the room under the toolbar (D-449): a few rows,
  or none to show, end the frame under the totals; only a longer list fills the room and scrolls inside it. In a short List the
  chosen rows' bar floats in a room of its own between the rows and the totals.
- In a short window a project's view, whichever it is, and My work's list keep a height of their own, or the whole of the
  scrolled area where that is shorter, and the screen scrolls to it (D-492): a wheel or a finger past a view's end goes on to the screen, and what the
  keys, a row's drag or a choice reaches is scrolled into the window. With room under the head the screen stays still.
- **The List's head is a row of the grid** (D-429): its column names sit inside the scroller, sticky at its top, a shadow under
  them once rows run beneath; each is a column header, and the one the sort follows says it (`aria-sort`). Each draws its
  column's type before its name (D-458), 14 px in the tertiary ink and hidden from a screen reader, so a head's name stays
  its column's: Item a "T", Status a dashed ring, the person columns a person, Start and Due a calendar, Priority bars, Labels
  a tag, Estimate a clock, Last edited a pencil; a person's column narrowed to its faces keeps the icon alone. A click, Shift+click, Enter or
  Space on a head sorts (D-432, above). ↑ on the first line
  reaches the head (Item, or the head left last), ← → Home End walk it, ↓ or Escape go back; the rows and heads keep one tab stop
  between them (a stage row's buttons and the focused row's status pill are still stops of their own). A row the keys reach stops
  8px clear of the head and of the chosen rows' bar; a row pressed with the pointer stays where it is, so the click lands. The List is a tree grid in every grouping (a group's head
  level 1, expanded or folded), a chosen row says selected and the row open in the panel current. No head on a phone. Every column keeps
  its width at any window (D-433): wider than the frame, the rows scroll sideways with the box and Item pinned at the left
  (Item at most 40 % of the frame, nothing pinned past half of it), Item's edge firming once scrolled, and a stage or group
  heading held in sight. A person's column 64 px wide or less shows faces alone.
- **A List column head resizes, moves and has a menu** (D-440). Its grip, 8px across the edge that moves (24px for a coarse
  pointer), shows as a thin line on the head's hover and in the focus colour while held: where the columns leave room in the
  frame, Item takes it, so every column after Item moves its start edge and the grip is there (Item then has none); where they
  fill or overflow the frame, the grip is on each column's end edge, Item's too. A drag follows the pointer in 4px steps within
  the column's bounds, stops where the edge would leave the pointer (Item at its own width, or the columns just fitting), is
  said once let go, and Escape puts it back; a double click gives the standard width back. A head dragged among the others
  (not Item, not the box) leaves itself faint and shows a 2px line in the focus colour where it would land; Escape puts it
  back. The chevron (on hover and focus; always for a coarse pointer; out of the head's name and the tab order), a right click,
  or Shift+F10, the menu key or Alt+↓ on the focused head open the column's menu (keys above), always
  under the head's lower edge, so its name stays in sight; Width there says the width and, one level in,
  Narrower and Wider change it a press at a time, with no drag or key; Set with the arrow keys resizes from the keyboard, the
  width beside the head's name while it does. Item's has its sorts and its width alone. A head carried to the frame's edge
  scrolls the columns. A project's own field is a column like the others (D-543): it sorts, moves among them, resizes and hides
  by the same head and menu, which ends with Edit field… and Delete field… for whoever may manage the project's fields and with
  neither for anyone else; deleted by somebody else, it takes its open menu or its drag with it. Every change is the view's
  (`cols=`, `w=`, `sort=`), said politely, and a resize draws no row again until it is let go. Status, Assignee, Priority and
  Due's menus group by their column (D-445), and Filter… opens the filter card on it (D-542); the column the List is grouped by already says so, off.
- Chat keeps its own buttons until its redesign.

---

## 8. Required states

Every view implements all four, **and a test asserts each one renders** (D-53). A list's loading state is rows shaped
like its loaded ones in the same card, and its error sits in that card too (D-346). An unhandled empty
state is an incomplete feature, not a polish item (`CONTRIBUTING.md` §4) — a screen missing one is
missing specified behaviour and does not merge.

| View | Empty | Loading | Error |
|---|---|---|---|
| Channel feed | "No messages yet" in the middle of the feed + composer focused, and under it what this person can do: say what the channel is for, join it to write, read what the owners and admins post, or, for a guest, see only what is sent after they joined, which is also what the top of their messages says in place of "This is the beginning of the channel". An archived channel, or one left or taken away, says so in the same place | Skeleton rows, no spinner | "Couldn't load messages · Retry" — the composer stays usable |
| Browse channels | "Nothing to join", or "No channels yet" where there is none, + **New channel** (never to a guest); no match for what was typed names it | Skeleton rows | Retry |
| Search | "No matches for `<query>`" + scope hint: where it looked, and whose words (D-166) | Inline progress in the input | Retry, query preserved |
| Notifications | "Nothing needs you" | Skeleton | Retry |
| Open questions | "Every thread is resolved" | Skeleton | Retry |
| Incident (panel) | "No incident" — declare one when something here is on fire; when the last was resolved | Skeleton, in the panel; the banner draws nothing until it knows | Retry in the panel; a timeline that fails says so with Retry, the controls still usable |
| Pins (panel) | "Nothing pinned yet" — pin a message everyone here should keep at hand | Skeleton rows, in the panel | Retry in the panel; a list that could not be brought up to date says so, with Retry |
| Channels to join (after an invitation) | "There are no public channels to join yet" + the way into the workspace | Skeleton rows | Retry; a join that fails part way names the channels and why, keeps them picked, focus on the button that tries again |
| Files (panel) | "No files yet" — what is shared here gathers in this list | Skeleton rows, in the panel | Retry in the panel; a further page that fails says so above **Load more**, and a list that could not be brought up to date says so, with Retry, keeping what it shows |
| Image viewer | n/a — opened on a picture | The thumbnail, in the picture's own box, until the full image has loaded | "The image did not load" + Retry; Download and Open original stay (D-159) |
| Thread | n/a — never rendered empty; a link to a root the channel does not hold says so in the panel | Skeleton under the root, in the panel | Retry in the panel, root intact; a root that could not be read back, Retry in its place |
| No workspace (`/`) | "You are not in a workspace yet" + the form to make one, where this server would let the person; otherwise "Ask for an invitation" and no form — never a form that would be refused (D-155). Either ends with **Sessions & account** (`/account`: the same cards without a workspace) and **Sign out** (D-534). A refusal anyway, the rule having changed under the form, says to ask for an invitation above its button | n/a — the session gate's skeleton | The form's failures above its button or under the field they name |
| Invitation | n/a — a link always names a workspace or says it does not open | Skeleton card | "This invitation does not open" + the way home; any other failure, Retry |
| Sign-in | **A server with neither way connected** (a fresh one, waiting for its setup): *This server is not set up yet* — *Neither GitHub nor an emailed link is connected yet, but you can still sign in with a password. If you run this server, you can finish setting it up in the browser.* — and one link, **Set up this server**, which opens `/setup`, under the password form, which is never absent (R30). Otherwise the screen offers what the server has connected: GitHub's button where an app is, the link action where it sends mail, the password form always, and no other way until the server has said (D-138, D-179) | The password form is there from the first frame; a skeleton the height of a button, announced as loading, stands for the other ways until the server says what it offers; the button is busy while it asks | The methods cannot be read (after a few automatic tries): the GitHub button stays, as it was before the screen asked at all, the password form stays (it does not depend on the answer) without the link action, and one small line says *Which ways of signing in this server offers could not be read.* with **Try again** — the server answers a button it should not have offered with a defined 404 (`API.md`), and a failed round trip is already said here. One sentence per reason a sign-in came back unfinished (`API.md` §2): what happened, then what to do, above the same button (D-121); `email-taken` has two, chosen by whether the email form is shown. The email form: the same sentence whatever the address once asked, a refused address under the field, "switched off" or the failure above its button |
| Setup wizard (`/setup`) | n/a — a first step is always the code | Skeleton while the status is asked; each **Try the connection** busy while it calls out | A wrong code under its field; five wrong codes, said as a lock with the time it ends and that a restart ends it; setup not available — finished, or held by another browser, which the server does not tell apart (`API.md` §2) — said as one page naming both, with the fifteen minutes and the restart; too many tries from this browser, said with the wait; a failed try as its reason's three parts and nothing saved (§11); a finish refused, with the way back to a step that would allow it |
| Sign-up | n/a — a form, always | The button busy while it asks | On an *invite-only* server without an invitation, one sentence that an invitation is needed, with what to do; an address refused under the field; "switched off" or the failure above the button (D-179) |
| A workspace with nobody else | "Only you are here for now" + **Invite people** | n/a — the sidebar's skeleton | A send that fails says *not sent* and keeps the link to copy (D-179) |
| Invite people (dialog) | n/a — always the link, and the address field where the server sends mail | The send and the link buttons busy while they ask; the field is held | *Could not send the invitations* / *Could not make a link* above the link, the addresses kept; each address refused named with its reason (not an address, a daily limit, no mail on this server), the rest *asked of the mail server*, never *sent*; the link shown whatever happened |
| GitHub issues (Settings → Integrations), Create issues as you (Sessions & account) | Not connected, and not allowed, each in one sentence; not drawn at all without a GitHub App | Not drawn until the status is known | A refusal beside the button; the status is not changed by a failure (D-246) |
| Administration → Server (Settings → Server) | Each way in not connected says what that stops and offers to connect it; the two policies always have a value | Skeleton cards | A failed try as in the wizard, nothing kept and what was typed still there; the settings that could not be read, with Retry; a secret the key could not open, on its card; a setup still open, said in a sentence; anybody who is not the administrator is *not found* |
| Administration → Modules | *This server carries no modules*: the core always runs | Skeleton cards; the chunk's own skeleton while it loads | The list that could not be read, with Retry; a stop with no reason, said on the field; a stop that takes the product down cannot be sent until it is ticked as meant; a cluster not ready for a stop, in one sentence with what to do, the dialog and the reason kept; a resume that failed, on the module's card, which stays stopped; anybody who is not the administrator is *not found* (D-323) |
| Administration → Workspaces | *No workspaces yet*, to make one for somebody or to let people make their own; with a search or a status, *No matching records* | Skeleton cards | The page that could not be read, with Retry; a workspace that is not there is *Nothing here*. Making one says a taken short name, an address no account holds and an account that cannot sign in under their fields. A workspace none of whose owners can sign in offers *Hand over*: its window reads the members as it opens (skeleton; Retry; *No member can take it*), says when an owner can sign in again and that nothing changed, when the person chosen can no longer be chosen or is the directory’s to change, and when further members could not be read, with Retry; it says former owners stay owners, and once handed over the focus is on the page’s heading (D-567) |
| Administration → Server audit log | *No matching records* | Skeleton cards | The page that could not be read, with Retry. An entry names the account and the workspace it is about; an erased account is *Deleted user*, a deleted workspace has *(deleted)* after its name, a link for somebody with no account yet says that the log keeps no address, and the ids stand under *Technical details* (D-278) |
| Administration → Server identity, New account admission | The fields as they are saved | Skeleton cards | What is not taken is said at its own field, which has the focus: an address says which kinds are, a list of domains names the entries. A domain with letters beyond a to z is sent and shown in its `xn--` form; with capitals it is not guessed (D-278) |
| Sign-in link | n/a — a link always names its address or says it does not open | Skeleton card | "Not complete" for a fragment that is not a link, "used or expired" for one that does not open — each with the way back to sign-in; any other failure to show it, Retry; a failure to sign in, said above **Sign in**, which stays |
| Password reset, asking (`/sign-in/reset`) | A server that cannot mail, or no longer takes passwords, says which and offers only the way back to sign-in | Skeleton card while the methods are read | An address that is not one, under the field; a wait told in minutes; an unreachable server, retried with the typing kept; *This server cannot send email* naming the administrator; anything else, *The link could not be asked for* — each above the button, the address kept (D-363 §9) |
| Password reset, the link's page (`/sign-in/reset#<token>`) | A fragment that is not a token is *This link is incomplete* on the asking card | Skeleton card while the address is read | "Used or expired" for a link that does not open — when shown or when spent — with **Ask for a new link**; a link that could not be read, Retry; a password that breaks a rule, beside its field and before the link is touched; a wait in minutes, an unreachable server, any other failure, above **Change password**, the typing kept |
| An administrator's link (`/sign-in/password#<token>`) | A fragment that is not a token is *This link is incomplete*, with whom to ask | Skeleton card while the address is read | *This link no longer works* when it is shown or spent after its end — the form goes, no Retry, the person who gave it is the one to ask; *Passwords are off on this server*; a link that could not be read, Retry; a missing name or a password that breaks a rule, beside its field and before the link is touched; a wait in minutes, an unreachable server, any other failure, above the button, the typing kept |
| Native sign-in (`/sign-in/native`) | n/a — a pair the tab holds always asks; without one it says the sign-in has expired | Skeleton card while the session is read, and the button busy while the code is asked for | *Purlay for Mac was not opened* (or the client that asked) above the button, which becomes **Retry**, the pair kept; a session that ended meanwhile goes to sign-in saying so, the pair kept for after (D-191); a browser too long signed in for `prompt=login` is asked to sign in again, the pair kept (D-356) |
| How long history is kept (owner) | n/a — always a window, forever by default | Skeleton in the dialog | Retry in the dialog; a save refused is said above the buttons and the choice stays. A shorter window is said in full and its button is red and names what it deletes (D-139 §4) |
| Exporting the workspace (owner) | "You have not exported this workspace yet." | Skeleton in the dialog; one being made says so, and the list is read again until it is not | Retry in the dialog; one already being made is said, and the list read again; any other refusal above the buttons. A failed export says why by its code; a ready one is a link that works once; once followed it reads "Downloaded", says to export again if no file arrived, and the list is read again so what the server holds replaces the guess (D-140) |
| Your data (Sessions & account) | "You have not exported your data yet." | Skeleton in the card; one being made says so, and the list is read again until it is not | Retry in the card; one already being made is said, and the list read again; past the day's limit, how many a day; any other refusal beside the button. An account suspended or erased before it was made is said as such; the rest as an owner's export (D-241) |
| How you sign in (Sessions & account) | n/a — always an address, and whether a link to it signs in; a provider's row is there only when it is linked, and is not offered otherwise | Skeleton in the card; while a provider is removed the button is busy and the question stays open | Retry in the card (D-176, D-179). A removal refused: under the field it is about, or over the buttons — nothing else signs in any more, a wait in minutes, a sign-in too old with the way to a fresh one, anything else with its reason; the typing kept (D-507) |
| Passkeys (Sessions & account, a row and its dialogs) | No key: the sentence and the button. None and none to be added: no row | Part of the ways-in card; while the device is asked, *Waiting for you* with **Cancel** | Not added, or not clear whether it was: why, with **Retry** where trying again can help. A removal or a name refused: over the buttons or under the field, the typing kept. One gone already is said, and the list read again (D-566) |
| Set a password (Sessions & account, a dialog) | n/a — offered only where the account may choose one | Not drawn until how the person signs in is known | A broken rule beside the field, before anything is sent; a sign-in too old, with the way to a fresh one; a wait in minutes; any other refusal above the button, the typing kept; one set elsewhere meanwhile closes it with a toast, and the row says what is so now (D-481) |
| Where you are signed in (Sessions & account) | n/a — this session is always there | Skeleton in the card | Retry in the card; a sign-out refused puts the row back and says why in a toast (D-193) |
| Archived channels (General) | "No channel is archived." | Skeleton in the card | Retry in the card; a restore refused because the name is taken says to rename the other channel first (D-232) |
| Quiet hours (Notifications) | Off, with the profile's zone named; without a zone, a link to Profile | Skeleton in the card | A save refused or failed is said beside Save, and what was set stays (D-234) |
| Email (Notifications) | Not drawn where the server cannot send mail or the address is not verified | Not drawn until the server has said whether it can be offered | Whether it can be offered could not be read: said in the card, with Retry; a change refused is put back and said in a toast (D-240) |
| Stop link (`/mail/stop`) | n/a — a link always asks, or says it is not complete | The button busy while it asks | "This link does not open" for one too old or unknown, with the way to Purlay; any other failure said above the button, which tries again (D-240) |
| Erasing one's account | n/a — the dialog always says what goes and what stays | The button is busy while it asks | A username that is not theirs under the field; a session too old, with the way to sign in again; the workspaces they are the last owner of, by name; any other failure above the buttons. Done, the sign-in screen says the account was erased (D-139 §5) |
| Open invitation links | "No links are open" + **Make a link** | Skeleton rows | Retry |
| People (sidebar) | "Nobody else is here yet" + **Invite people…** for an owner or an admin | Skeleton rows | Retry |
| Channel details: members | "Nobody is in this channel. Anyone can join it." | Skeleton rows | Retry |
| Channel details: GitHub repositories | "No repository is connected…" above the Connect form | Skeleton row | Retry |
| Channel details: incoming webhooks | "No incoming webhook…" above the Make webhook form | Skeleton row | Retry; a make or a revoke refused is said above the form, a name refused on its field; made already by a press whose answer was lost and in use since, it is said to be in the list, which is read again at once with the form left open (D-245) |
| Channel details: History (owner) | — (always a setting: the workspace's window until changed) | Skeleton row | Retry |
| Edit history | "No earlier versions: they were not kept, or were removed." | Skeleton row | Retry; older versions that fail to come are said below the ones shown |

**A screen that fails to draw** is replaced by "This screen stopped working" with **Reload** and
**Go home**; the rail and the sidebar stay, and going anywhere else draws afresh. A failure outside a
screen says "Purlay stopped working" with the same two ways out. Never a blank page (D-96).

**Unsent messages of a channel the person lost** — archived, left on another device, or their
membership ended, or gone from the channel list read after a time offline — are removed, and one
notice says how many were removed and why. Nothing could send them, and kept they would wait with
no screen to show them (#521).

**Connection loss** shows a single non-blocking bar: `Reconnecting…`. The composer stays
enabled — messages queue and send on reconnect (`ARCHITECTURE.md` §5.4). Disabling input on a
transient network blip is the failure mode this whole architecture exists to avoid. A send that
never reached the server is still `failed` after its three seconds (§3.1), with Retry and Delete, but
its words say it goes on its own when the connection is back — not to check the connection and try
again, which is what the product is about to do for the person (#685).

**Deep Work** shows a persistent, quiet indicator in the header with its expiry, and the account menu
says the minutes left. A mode you can forget you are in is a mode that loses you messages.

---

## 9. Visual system

Decided here so Phase 0 does not invent one at random. Shadows are layered (a contact line and a soft spread), times are set in Inter with tabular figures, and the composer's key hints are spoken, not printed (D-362). The words on screen follow one set of rules in both languages:
no period after a short string, error titles that say what did not load, one Turkish name for each thing (D-348),
and Turkish addresses the person as *siz*, with a control's command left as the bare verb (D-350); apostrophes are typographic and English is British (D-351).

> **These values are tokens, and the tokens are the only source.** Colour, spacing, type scale,
> radius, shadow, motion duration and easing are declared once, in `packages/tokens/tokens.json`,
> and consumed through the theme; a literal in a component is a lint error. What makes an
> interface look designed rather than assembled is the absence of a way to be inconsistent.
> (D-52, D-97) The numbers quoted in this document are the file's, repeated where a diagram
> needs them, and a test fails if they drift.

- **Type:** Inter for prose and, with tabular figures, for a time, a date, a size and a count (D-476); JetBrains Mono for what
  is machine text — code, a key, a hash, an address — served from this origin in Latin and Latin Extended (ı ç ö ü are in the
  first; Inter's Ğ ğ İ Ş ş ₺ are a file of their own, JetBrains Mono's are in the second) with a system stack
  behind them while they load (D-110). Inter is its variable cut in every module, its optical
  size following the type size (D-471). Base 14px, code 13px, line-height
  24px prose / 20px code, on the 4px grid (D-387).
- **Colour:** dark and light ship together (D-98), the OS preference until a person chooses, the
  choice kept per device. Both are designed together: neutral greys (the dark theme's carry a faint cool tint, and its ground is a near-black, D-318), one blue accent and a navigation
  that is a light neutral in the light theme and the dark navy in the dark (D-110, D-180). Check boxes and radio buttons are one primitive, the browser's input drawn in these tokens (D-182). Every colour pair is computed in both. Never colour alone
  to carry meaning: resolved, failed and unread each pair colour with a glyph or weight, for contrast
  and colour-blindness both.
- **Contrast:** WCAG AA minimum, including code syntax tokens, which are the usual casualty.
- **Forced colours** (a Windows contrast theme) drop fills: what a fill alone tells keeps an edge or a mark in a system colour
  there, the row the keys stand on in a list among it (D-518).
- **Landmarks:** what the page shows is inside one; an open menu is not the page's and is in none (D-519).
- **Motion:** a system, not an absence (the owner's requirement of 2026-11-30, which replaced "Motion: quiet"; recorded in D-366;
  the durations and curves are the tokens `duration-feedback`, `duration-opening`, `duration-panel`, `duration-layout`,
  `easing-enter`, `easing-exit` and `easing-spring` beside the older ones, and the primitives are `ui/motion.ts` and
  `ui/flip.ts`). The interface moves so a person sees **where things went and what caused it**, and it
  stays fast: motion follows the change, never delays it.
  - **What moves, and how long.** Feedback on the control itself — hover, focus, a press — in 100ms. What opens from a
    control — a menu (Chat's and Projects' alike; a List cell's editor menu goes with its editor, at once), a submenu, a tip —
    grows out of it in 150ms and leaves in 100ms (D-211); a submenu stays open for a pointer on its way to it, in one stroke
    too, whichever way it went before; the palette and a dialog in
    150ms with the backdrop fading alongside; a toast rises into the page's middle, the dark strip, over the composer and whatever else
    stands at the foot (D-211, D-541, which left the corner of D-322). A panel that slides in beside a list (an item, a thread) in 250ms. **Layout moves** — a row or a
    card changing place after a drag, a sort, a filter or an arrival; a tree branch opening or closing; a bar on a timeline
    settling after it is let go — in 250ms by FLIP (measure first and last, animate the difference with `transform`),
    so a thousand rows never animate their layout. The selected tab of a side-by-side group, and of every list's filter,
    slides to its new place in 200ms. What the person adds to a list — a work item, a bookmark, a reaction — rises into its
    place in 200ms over a fill of the accent that fades in four times that. Nothing but a celebration lasts longer than
    300ms: a new release's notes opening throws confetti (about 3.6s, never looping, the token gate's exception;
    sending 🎉 sets off nothing, D-361). Another is a chart drawing itself in on the Overview's dashboard (approved
    v1.5, `duration-reveal-*`, at most 1s; the owner kept the exception on 2026-12-02): once a session, when its data first
    lands, never on a return from the Table, a filter or a refetch; a change of the trend range redraws the burn-up alone. The
    numbers are readable from the first frame, so it delays nothing; its counters count up once with it. A third is a List
    cell whose save the server took: the accent's soft fill fades behind its new value over 1.2s (`duration-save-fade`, the
    table spec §7, D-448). The value is there from the first frame, so it too delays nothing; under reduced motion no fill
    shows. The last is a flow's moment, up to 1s (`duration-moment-*`, on `easing-moment`, which sets out and comes to rest
    gently): the step it marks is made first, a press or a key ends it at once, and under reduced motion it is not drawn.
  - **Curves.** One family of easings in tokens: *standard* (in place), *enter* (decelerating, for what arrives), *exit*
    (accelerating, for what leaves) and *spring* (a slight overshoot for what settles after a drag), each a CSS
    `cubic-bezier` or `linear()` curve, so springs are CSS and need no script.
  - **The chat feed moves too** (the owner's decision of 2026-11-30). A message that arrives or is sent while the person is
    following the bottom of the feed rises into place in 160ms (`opacity` and a short `transform`), a reaction and an edit settle
    in 120ms, and a day's separator and an unread line fade in. It never delays reading or sending: the movement follows the
    change, a sent message is shown at once, scroll anchoring holds, and a burst of messages (a history page, a reconnect's
    catch-up, a channel just opened, a person scrolled up) is drawn without movement. Rows are windowed as long lists are, and the
    frame budget below holds in a channel of ten thousand messages.
  - **What does not move.** Text being typed, counts and numbers, a feed being filled in bulk, and anything a person did not
    cause or is not looking at. Nothing loops but a progress indicator.
  - **Only compositor properties** — `transform` and `opacity` — animate; never width, height, top or left. Reads and writes of
    layout happen in separate frames; rows carry `contain`; a dragged element moves by `transform` only.
  - **Waiting is shown, not hidden.** A view loads behind a skeleton of its own shape (a tree's indentation, a board's columns, a
    timeline's bar lanes) so nothing shifts when the data arrives; a person's change is shown at once (optimistic, as the
    projects design §6.25 specifies) and a refusal moves it back with the reason.
  - **Measured, in a real browser.** Scrolling, dragging and opening hold a frame budget (p95 ≤ 16.7ms, no long task over
    50ms) on the performance profile, at the largest data the module allows; the projects plan's performance gate runs it each
    milestone.
  - **Reduced motion is honoured entirely.** Under `prefers-reduced-motion: reduce` every duration is 0ms, nothing slides,
    grows, springs or throws confetti, and a position changes at once (`ui/reduced-motion.ts`); a test asserts each moving
    component draws no movement class under it. Two exceptions fade over `duration-calm` (100 ms) on
    opacity alone, so the change is still seen: the left menu's transitions (§2, D-376) and the sign-in card (§11, D-434).
  - **The hand-off** (D-434). A sign-in made on the card becomes the workspace in one movement: the card's server side grows into
    the rail and the sidebar in 250ms while the card leaves in 100ms and the workspace comes in over 200ms. In a narrow
    window, whose navigation is a drawer, the two pages cross. It starts when the identity is known and delays nothing: where
    it cannot run, the page changes. Where the moment of signing in plays, it takes this one's place.
  - **Moments** (D-468). Three steps a person made have a moment of their own, drawn over the page that has already changed:
    signing in, by a password, a code or a link (the button gathers into a point and the mark's three parts join over it), a Yap
    (the idea's window closes into a green tick) and work made done (its glyph draws itself and its row or card is tinted
    green, in the List, on the Board, or on the panel's pill). A press or a key ends one at once; another person's change
    plays none; under reduced motion none is drawn.
- **Dark first.** Screens are designed in the dark theme first and checked in all three — light, dark and midnight — with
  computed contrast and a visual snapshot each; the light theme is not the one that is right by default.
- **Radius / elevation:** one ladder, 4, 8, 12, 16 and the pill (D-404): 8px for a control and a row, 12px for a card and a
  popover (a menu, a date picker, a hover card), 16px for an overlay (a dialog, the palette, the composer, a toast). A
  nested radius is the outer one less the padding between them: a row's 8 sits in a menu's 12 and its 4px of padding; an
  overlay's 16 would break that, so a menu is not one. Bars and ticks are pills. The interface is flat: regions are told apart by tone, and only what sits above
  something — an overlay, the hover controls, the composer, a card inside a message — has a shadow.
- **The mark:** the owner's artwork, in blue gradients, one drawing with a set of colours for a light ground and one for a
  dark ground. The setup and invitation screens show it on a white tile through the one component, `LogoMark`; the tile is
  the `on-accent` token, so it is a clear shape in every theme. The sign-in's wordmark stands on the theme's own ground and
  takes the colours made for it. The installed application's and the Home Screen's pictures have a light ground of their
  own, and the tab's icon is a small flat drawing that follows the browser's scheme. The mark's colours are the brand's and
  the only colours in the product that no token names (D-339, D-485).

---

## 10. Not in Phase 1

Custom themes · resizable panes · rich link previews for non-GitHub URLs · emoji
picker beyond a recent/frequent row · read receipts · threads in a popped-out window. Pinning,
saved items and a status line were pulled into Phase 1 (D-130, D-128, D-131) and are in §2; message reminders
came later (D-315, §3).

Some are permanent non-goals (`PRD.md` §6); the rest are simply not the wedge.

---

## 11. Setting up a server and making an account

D-179. The reference for how these look is the owner's three prototypes — the wizard, its error states
and the sign-up flow; every colour and size comes from `packages/tokens` (D-97), never from them. Where
this section and a prototype differ, this section is what is built.

**The setup wizard** is `/setup`, and the only screen a server with no user answers. A server with a user
answers `/setup` as it answers any address that does not exist; the page itself, on a finished server, says so, with one link — *Go to sign in*, or *Open Purlay* (the app's root) to someone already signed in. After a refused try the GitHub step shows one primary action, *Try again*, not a second *Try it* beside it. It is a focused page, like the welcome
step: a list of the eight screens down the left, each with a name and a line saying what it holds, the
current one marked and the finished ones ticked, and on the right the step — *Step 4 of 8*, its title, a
sentence, then the form. A line under the list says everything can be changed later in
**Administration → Server**. On a narrow window the list is not drawn and the *Step n of 8* line alone
says where the person is; nothing is missing, as in §2.

**Eight screens, nine steps.** The table's seven rows and the finish are the eight screens; the server
records nine steps (`SETUP_STEPS`), because the address and the sign-up policy — row 3 — are two of its
steps and one screen: confirming posts both, in that order. A screen is *done* when the server has passed
its last step. A person who closes the window comes back to the first screen not done; one already done
can be walked back to with **Back**, shows what was kept (the administrator, the workspace, *GitHub is
connected*), and a screen that keeps a secret never shows it again. The page asks the server for its
status once, on entry, and for its state once and again only after a step changed something — never on a
timer and never when the window gains focus, since the status shares the sign-in rate-limit bucket.
`/` on a server nobody has set up, for somebody not signed in, goes to `/setup`; every other address goes
to sign-in as it did.

| # | Step | What it asks, and what it does |
|---|---|---|
| 1 | **Setup code** | Before the code is asked, the page compares the address the server is configured for (`appUrl`, from `GET /setup/status`) with its own: when they differ it says so and links to `APP_URL`, since a code sent from another address is refused. "You own this server." The code the latest start wrote to the log; the sentence says where to find it (`docker compose … logs api`) and that it works for **one hour** — a restart writes a new one. A wrong code is said under the field. After five wrong codes setup is locked for fifteen minutes, the right code included; the page says so, says when it opens again, and that a restart of the server, which writes a new code, ends the lock at once. Accepted, this browser holds setup: another browser sending a code is told setup is not available — finished, or in progress in another browser; the server answers both alike, so the page names both. If the browser that holds setup has not been seen for fifteen minutes, a code from a later start takes the setup over at the step it reached, and the page says so: "Setup was started in another browser. If that browser is gone, wait fifteen minutes, restart the server and enter the new code; you carry on from the step it reached." |
| 2 | **Administrator account** | Name, email address and password. Says, before the button, that the address is **not verified yet** and is verified by the message the Email step sends — never by a sign-in link, which the library would let **remove the password and sign every session out**, and which is therefore never sent to an unverified address (D-179 §4). The password rules are the policy's (`passwordProblem` in `@purlay/types`, D-179 §4) — ten to 128 characters, not the address or the name or a word of it, not one of the commonest or one of them with digits added, not one or two characters repeated — shown before the field, and a refusal says which rule it broke |
| 3 | **Server address** | The address people open — `APP_URL`, shown, with GitHub's callback address; changing it is a deployment setting (Ruling R35) — and the one choice about sign-up: *Anyone can create an account* or *Only people who are invited* — the second already chosen |
| 4 | **Sign in with GitHub** | Why, then two numbered parts: *1 · Create an OAuth app on GitHub*, naming the path to take there and showing the callback address to paste, with **Copy**; *2 · Paste the values* — Client ID and Client secret, with the note that the secret is stored encrypted and never shown again. **Try it** checks the pair with GitHub and keeps nothing; **Save and continue** tries it and keeps it only if GitHub accepts it (two buttons, since a person may want to look before keeping — *Settings → Server* has the one, which is why it says *one button, not two*); **Skip for now**; **Back** |
| 5 | **Email** | The mail server and the sender; says what mail is for — sign-in links and invitations. **Try the connection and continue** sends a test message to the administrator's address — the letter that verifies it (below); skipping says what then stops working. The sender is **one plain address** — no name before it (*Purlay <x@y>* is refused), said in the hint before it is typed and under the field when refused, as the mail server's address is under its own field. Where the letter never came, **Send the letter again** (on this screen once connected, and beside the *We sent a message* line) sends it again through the relay already kept — the page cannot name it, since it is never shown again — and says *the link in the earlier message no longer works*; a relay that now refuses is said as a try is, by where it stopped, and the earlier link keeps working. Once the address is verified it reads **Send a test message again** |
| 6 | **First workspace** | A name and an address, as *Create workspace* asks (D-124); it starts with `#general` (D-174) |
| 7 | **Invite your team** | Copies the invitation link, and where mail is connected also sends it to addresses typed in. **Skip for now** is as good as any other way to go on |

**Nothing is saved on a failed try.** Steps 4 and 5 call the service for real before they save. A try
that fails shows, in this order, the same three things: **what happened** in a sentence under a red
heading, **how to put it right** as a short list, and **what the service answered**, as it said it, in a
monospace line. The field that is wrong is outlined, and the button becomes **Try again**; **Skip for
now** and **Back** stay. The email step also lists what it managed, one line each — *server address
resolved*, *connection made, TLS on*, *login rejected*, *test message not sent* — a tick, a cross, or a
hollow circle for what was never reached — read from the reason, since each reason is where the try
stopped: `unreachable` and `tls-failed` at the connection (a refused port is the common case, so the address line is ticked), `auth-failed` at the login,
the three refusals at the message. Each reason is a sentence of its own (`ProbeReason`, `API.md` §2) and
the build refuses a reason without one. The reply line is the service's words with whatever was typed
into the form taken out, at most 200 characters (D-179 §4.4). The wording of every reason but
`secret-rejected` and `auth-failed`, the prototype's two, is the builder's, to be confirmed:

| Reason | What happened | How to put it right |
|---|---|---|
| `secret-rejected` | GitHub knows the app and refused the client secret | Open the app's page on GitHub, **Generate a new client secret**, copy it at once — it is shown once — and paste it in |
| `client-unknown` | GitHub knows no app with this Client ID | Copy the Client ID from the app's page on GitHub again — the app may have been deleted, or the ID belongs to another GitHub (an Enterprise Server) |
| `auth-failed` | The mail server accepted the connection and refused the login | The password may be wrong or expired; the account may want an app password (usual with Google and Microsoft); the user name may need to be the full address |
| `tls-failed` | The server was reached and the secure connection failed | Use the port and the `smtps://` or `smtp://` form the provider names; a certificate this server does not trust is refused, and a relay past this machine must offer TLS unless the link to it is private |
| `unreachable` | Nothing answered at that address, or not in time | Check the host and port, and that this server may connect out to it |
| `sender-refused` | The login worked and the sender address was refused | Send from an address this account is allowed to use |
| `recipient-refused` | The mail server refused the administrator's address as a recipient | Check the address in the administrator step; some relays send only to their own domain |
| `message-refused` | The mail server took both addresses and refused the message | The relay's policy refused it — often the sender's domain (SPF, DKIM, DMARC): send from a domain the relay may send for |
| `unexpected-reply` | The answer was not one a working server gives: an error or a busy reply from the service itself, a redirect, a reply too long to be one, or a web server, a proxy or another service at that address | Try again in a minute; if it stays, check the address — the reply shown says which it was |

**An app or a relay that is only in the settings** — put there by the environment (`GITHUB_CLIENT_ID`, `SMTP_URL`
and the others seed the settings on the first start, D-179 §6) and never tried — is **not called connected**: the
step says it is set in the server's environment and has not been tried, that a way in counts for the setup only
after a try, and offers *Try again* (enter the values and try them) and *Continue*, which **passes the step as it
is** — it is not left unpassed, and it counts toward nothing at the finish (§4.5). Only a try that worked is
*connected*.

**What the GitHub step cannot try is the callback address.** GitHub checks it only on its own screen when
somebody signs in, so the step shows the exact address — `APP_URL/auth/callback/github` — with **Copy**,
and says that GitHub's page *"The redirect_uri MUST match the registered callback URL"* means the app's
*Authorization callback URL* is not that address (D-179 §4.4).

**Settings → Server** (`/w/:slug/settings/server`, D-179 §4.8) is where the wizard's choices are changed
afterwards. It is **the server administrator's alone** — `isServerAdmin` on `GET /api/me`, never a
workspace role: an owner of a workspace is not offered it, and its address is *not found* for everybody
else, as the server answers `404` to the same people. It has its own heading in the navigation, *Server*,
under the account's and the workspace's, and is in the palette. Seven cards, in this order — the **GitHub App
for issues** (D-246) is the fourth, after E-mail: its App ID, slug, Client ID and secret, the private key (a
textarea) and the webhook secret, with the callback and webhook addresses to copy; tried as its client and then as
itself before it is kept, with `key-rejected` and `app-mismatch` said in the wizard's three parts; its secrets
never shown again; **Disconnect** asks once and says that links, the workspace token and feeds stay — over one query
that is read again after every change and never polled:

Each policy group and each connection form holds its controls until its request finishes. Accepted
policy, provider connection/disconnection and workspace-creator changes stay reflected even if refreshing
the page's data fails; that failure offers **Retry** alongside the last known settings. Only the public
view of a connection is cached, never its credentials. Cancelling a connection form forgets its secrets
and unsaved fields; opening a replacement then starts from the latest public settings. A form left without Cancel has its
fields again and never its secrets (D-520). Each disconnect
question starts afresh, including after a last-channel refusal was cancelled. The workspace-creator
choices follow refreshed settings until an unsaved edit is made.

- **Sign in with GitHub** — the status (*Connected* with the app's Client ID, or *Not connected* and one
  sentence on what that stops), the callback address with **Copy**, **Replace credentials** (or **Connect
  GitHub**) opening the wizard's two fields, **Try the connection and save**, and **Disconnect**. The
  server tries the pair with GitHub before it keeps it, so there is one button, not two: a try that
  fails is the wizard's three parts — what happened, how to put it right, what GitHub answered — with the
  field outlined, nothing kept and what was typed still there; one that works closes the form and says
  *Saved. GitHub sign-in uses this app from now on.*
- **Single sign-on** (D-200) — the organisation's OpenID Connect provider: the status (*Connected* with its issuer
  and the client ID, or *Not connected* and one sentence on what that stops), the redirect address to register at
  the provider with **Copy**, **Connect single sign-on** (or **Replace provider**) opening four fields — the
  issuer, the client ID, the client secret and an optional button label — a note that people are linked to an
  existing account only when the provider says their address is verified and that account's is too, **Try the
  connection and save**, and **Disconnect**. It is tried as GitHub's is (one button, nothing kept on a failure,
  what was typed still there), with the words said for a provider: *The provider knows this client and refused its
  secret.*, *The provider does not know this client.*, *That address answers, but its discovery document names
  another issuer.*, *That is not an OpenID Connect provider this server can sign in through.*, and the provider's
  own reply as text. There is **no wizard step for it**.
- **E-mail** — the relay's host (never its user or password), the sender, **Replace mail server**, and
  **Disconnect**. Under the fields it says where the test goes: *We will send a test message to
  ⟨your address⟩* — a plain letter, no link; **Send a test message and save** is the one button, and the
  failure is the wizard's, with the same reasons. While letters are **failing to leave**, the state reads
  *Emails are not being sent* instead of *Connected*, over a note saying since when, why and what to do; the
  server overview lists it among **Server problems** with a way to these settings. The next letter the relay
  takes, or a changed relay, ends it; one refused recipient does not begin it. The person who asked for a
  letter is told nothing new (D-138).
- **Who can create an account** — *Only people who are invited* or *Anyone*, each with its one sentence,
  which waits for **Save** (*Saved. This applies from the next sign-up.*). So do the two cards after it: an arrow key
  moves a choice, and each of these rules touches everybody, so choosing sends nothing. The card says *Not saved yet.*,
  whom the choice touches and what happens to those signed in now, the administrator included; going back to what is
  held leaves nothing to save, and leaving the page lets the choice go.
- **How people sign in** (D-239) — *Two-step verification*: *Optional* or *Required* (anyone with a password
  must turn it on before anything else, the administrator included); *Password sign-in*: *On* or *Off* (only
  GitHub, Google or single sign-on; *admin:reset-password* turns it back on). A choice waits for **Save** (*Saved.
  It applies from the next request.*); the two saved at once are sent one after the other. With none of GitHub, Google and single sign-on connected, the row says to
  connect one first, and the server's refusal says the same. Disconnecting the last of them while passwords are off is
  not offered: the dialog says why, and has no **Disconnect**.
- **How long a session lasts** (D-244) — two selects, whose choices wait for **Save** (*Saved. It applies from the
  next request.*): *Sign out when unused for* — *Never*, *1 hour*, *8 hours*, *1 day*, *1 week* (using Purlay in
  an open window counts; a window left open does not) — and *Sign in again after* — *Only the server's own
  lifetime*, *1 day*, *1 week*, *30 days*, *90 days* (however much it is used; `SESSION_TTL_DAYS` still ends it
  if sooner). Both apply to the browser and the native application, and to sessions already open from their next
  request: a session they end is signed out as any other — the next action, or the open window's socket within
  about half a minute, brings the sign-in screen.
- **Who can create workspaces** — *Only the first person*, *Anyone who signs in*, or *Only these GitHub
  accounts* with the logins typed, comma-separated, held to GitHub's login rule before they are sent and
  by the server after; **Save** is enabled only when something changed.
- **Accounts** are not here: suspending and lifting an account is the console's Users page (D-233, D-278); the card
  this page had is removed (D-354). There, *Sign out everywhere* on the administrator's own row says before it is done
  that this browser is signed out too, and then goes to sign-in.

**Disconnecting asks first.** The dialog names what stops. When no other way in would remain connected — the page knows
from which of GitHub, Google, single sign-on and the mail server serve — it says so **before** the button (*This is the last
way to sign in besides a password. Afterwards anyone without a password can no longer sign in…*) and the button reads
**Disconnect anyway**; the server is told so outright (`confirmLastChannel`). The end of the sentence is one of two: new people
can still be added with a link, and where, or nobody new can be, by whether the administrator can add people without mail
(`linksWithoutMail`, the rule the setup's finish goes by, D-503 §13). The question is asked either way: an account a provider made has no password, and is given no link to choose one. If the page was
wrong about it — somebody else changed the settings meanwhile — the server's refusal turns the same dialog
into that question, and nothing was taken.

**These changes ask for a recent sign-in** (D-517): GitHub, Google, single sign-on and the mail server, connected, changed or
disconnected, and on the Users page *Grant administrator access*, *Turn off two-step verification*, and a link to choose a password
where the server sends no mail. With a sign-in older than
fifteen minutes the form opens to *Confirm that it is you first* in place of its fields, with **Sign in again** and **Cancel**,
and a question has **Sign in again** in place of its button. *Password sign-in* asks when **On** is chosen
where it is off: the same words and buttons stand under the choice, which stays as it was. It says that this session ends and that signing
in again comes back to this page, where nothing is done by itself (D-546): the page says once that nothing was done yet. It names
the command that sets a password on the server for whoever cannot sign in, to be run before signing out. When the time runs out while
somebody types, the refusal stands over the buttons and the form stays as it is: *Nothing was changed…*, that signing in clears what
was typed, **Sign in again** as the main button, and the saving one unavailable. A server that does not say how old the sign-in is, or
an answer that did not come, opens the form as it is, and the refusal says the rest.

**A secret the key could not open** (`needsReentry`) says so on its card — *This secret could not be opened
with the current key — enter it again.* — and the card's form is already open, with **Disconnect** beside it to let the unreadable value go (the
same question, the same last-way-in rule): entering it tries it and seals it under the current key
(`docs/CONFIG.md`). A server whose setup is still open refuses these changes
(*The setup of this server is not finished yet…*): the wizard's steps are the way until then. Motion is the
wizard's: a form arrives with the step-in movement, a failure with the nudge, and under reduced motion
neither plays. It is a settings page like the others: skeleton cards while it loads, *Could not read the
server settings* with **Retry** if it fails, one column on a phone.

**The email step's test message is the administrator's own verification letter.** It names the server,
carries a link that works once for 24 hours, and says to ignore it if unexpected; following the link —
in any browser, during the setup or after it — marks the address verified (D-179 §4.3). The step says so:
*We sent a test message to `<address>`. Open the link in it to verify your address.*

**When a step is skipped it says what stops working.** Skipping email: invitation links are not sent and
only copied, email sign-in and *create an account by email* are hidden; GitHub, if connected, still lets
everyone in. Skipping GitHub is said the same way.

**The finish rule.** **Finish setup** is disabled until there is a way for other people to sign in; the
administrator always has the password (D-179 §4.5). GitHub's app and the relay count once their try
succeeded: the app accepted, the test message taken. **Where both were skipped**, the administrator adds each person by a
link (D-503 §13): the list ticks *A link you give each person*, and a note says where they do it once setup is
finished — **Add a person** on the console's *Users and administrators* page — and to give the person the link and an
invitation. Whoever does the setup runs the server, so the page named is theirs. That way does not count where
password sign-in is off, where only some email domains are let in, since only a letter proves an address,
or where a relay is in the settings and untried, since the links would be mailed through it. Then a warning says what to do — *Connect GitHub or email
first, so that other people can sign in* — over **Back to GitHub** and **Back to email**, and the button stays disabled. The
server refuses the finish too (`API.md` §2).

**Close and return.** The browser that holds setup comes back to the step it reached, with what it had
saved; a step that was not completed saved nothing. **Without email** (GitHub only), the sign-in screen
shows no email form, a workspace's invitation dialog shows the link alone, and nowhere is a person told
to check their email.

**Where the administrator alone makes accounts** (D-503) — a password signs in, no provider is connected and no mail is
sent — the sign-in card says *No account yet? Ask this server's administrator to add you* in place of *Accounts are created
by invitation* or the link to sign up, and an invitation opened by somebody signed out says that they need an account, to ask
whoever invited them or the server's administrator for one, and to open the invitation again then. Both are named, since the page
does not know whether the invitation is a guest's, whose address has to be confirmed, which only the person who invited them can
settle. Neither card promises a link, since the server may let in only some domains, and neither names the administrator, since anybody can open these pages. A server too old to say whether it
resets passwords by mail keeps its earlier words.

**Motion.** A step enters from the right and the screen under it rises into place; a finished step's
mark settles; an error nudges its field once. Each lasts 0.2 second, from the motion
tokens (`duration-step`, `duration-mark`, `duration-nudge`, within the token gate of §9), and none loops. Under `prefers-reduced-motion: reduce` **nothing animates**: the step simply
changes. A test asserts it, since a rule left to taste is skipped.

**Sign-in** (D-434). One card with two sides. The server's side, in the navigation's tone: the mark, the name its administrator gave
the server, its host, and at its foot what Purlay is. The other: *Sign in to Purlay*, an email field, a password field, **Sign in**,
and, under *or*, the other ways in. Under 900px the server's side is a row in the card's head, on a phone the card is the
screen, and in a short window the other ways stand beside the password. The card's top never moves: each step sizes the card,
and only its bottom edge follows. A field the on-screen keyboard would cover is scrolled to the middle of what is left, where the browser says the keyboard
took room (the visual viewport). With a pointer the address has the focus on arrival (the password, where the address is
known); on touch nothing has, so no keyboard opens unasked, and the address's **Next** goes to an empty password rather than
refusing it. **Forgot your password?** takes a finger's height on touch (32px with a pointer) between the two fields, which
stand a little further apart there, and never under the password field.

**A passkey** (D-566) stands under the rule after single sign-on and before GitHub and Google: **Sign in with a passkey** (*Geçiş
anahtarıyla oturum aç*), drawn only where the server says a passkey signs in (`APP_URL` a domain over HTTPS, or `localhost`) and the browser
has passkeys. Both are answered at once, so it is drawn with the other ways and nothing moves afterwards. One press asks for a
challenge, then the browser's own prompt, and a sign-in goes on as a password's does, back to the page asked for and to the app
that asked; no address is typed and no code asked for. The button is held while this runs. What it did not do is said under it,
and what is below glides: a prompt that was closed as a quiet line, *No passkey was used.*; a key the server does not take as
*That passkey did not sign you in. Try again, or sign in another way.*; a server that did not answer and any other failure in
the password's words; past the limit the wait is counted down and the button held. With no connection nothing is asked and the
focus goes to the card's own sentence that says so, as for a password. A passkey does not make a server set up: *not set up yet* is said all the same.

**One way at a time.** While a password, a link by email, a passkey or a company's sign-in is under way, or the browser is
leaving for GitHub, Google or single sign-on, the other ways do nothing and are drawn held. Every end that leaves the card
standing frees them: a refusal, a closed prompt, no answer. A page that was left for and did not come frees them after 15
seconds, and a card shown again out of the browser's history at once.

Each way is offered only where the server connected it: GitHub, Google, single sign-on (at the size of **Sign in**), the
company's door, and **Email me a sign-in link instead**, which asks for a link to the address typed, only where the server sends
mail; where the server admits only some domains (D-278) and the address is of another, the words after it add that new accounts are
only for those, the same whether or not the address has an account; while it is asked the link says *Sending the link* with the turning ring, once to a screen reader, and **Sign in** reads
unavailable. **The password is
offered** (R30) unless the server's administrator turned password sign-in off (D-239); then the card asks the address for a link,
where mail is sent, and a password tried from a page opened before is told *This server no longer signs in with a password.*
The form does not wait for the server's word on the other ways. The fields are named for a password manager (`username`,
`current-password`), the password can be shown and is a password again as the request leaves, and Caps Lock is said while it is
on. At the foot, where the policy is *open*, *No account yet? **Create an account***; where it is *invite-only*, *Accounts are
created by invitation.*; and what the server says of joining it.

**What it answers.** One line is kept under the password for an answer, so the usual sentence moves nothing. A wrong address, a
wrong password and an account with no password get the one sentence *Wrong email or password.*, so the screen never says
which accounts exist; the password is marked, selected and focused. Ten wrong passwords for an address from this browser's
network, or a hundred for any addresses, in fifteen minutes, and it says *Too many attempts. Try again in N minutes.* from
`Retry-After`, or in seconds below a minute: a wait, not a fault, in the warning tone, with the button held and the time counting down, let go by another
address — never that the account is locked, for it is not (D-179 §4); an answer to an address changed while it was asked holds
nothing. Where more people sign in at once than the server weighs, it says *Many people are signing in right now. Try again in N
seconds.* in the same place, as nobody's mistake (D-551); so does every other form that sends a password. A link refused during the wait is said in the same line, before the wait. A server that did not answer is not blamed on
the person. Offline, a line at the top says so and nothing is sent; when the connection is back, focus that was on that line goes
to the field the person was in, or the step's first. Each answer is read once: by the focus that moves to its field, or else by a
live region, which the card empties as it leaves (the hand-off's sentence a few seconds after).

**Its steps.** A right password of an account with two-step verification leads to the code: its own title, whose sign-in it is,
**Start over**, and a field that sends itself at the app's sixth digit (a backup code waits for **Verify**); the field is read with
what to enter and whose sign-in it is, only a wrong code empties it, and while a code is checked **Start over** and the other kind
of code read unavailable. Beside a backup code the form says whom to ask when both are lost: an administrator of the server (D-504). The password is not kept while the code or a link is asked. A link asked for leads to *Check your
email*, with the address and **Use another address**, which comes back to the address as typed. A person who left the card while
it asked is not carried anywhere by its answer. The step that leaves goes
the way the person goes, out in 100ms, and the next comes in over 200ms. Signed in, the button says so once the identity is read,
and the card becomes the workspace (§9).

**A link asks for the code too** (D-504). When the account a mailed link opens has two-step verification on, **Sign in** on the link's
page leads to the same step on the same card. The link is spent by then, so the way out differs: *Start over*, or a step that ran
out, says that the link works once and offers **Back to sign in** for a new one. The invitation or the application the link
came with waits on the page, and goes on once the code is right.

**A provider's first link asks for the code** (D-506). GitHub, Google or single sign-on, pressed for the first time for an account with
two-step verification on, comes back to the same step on the same card. In place of whose sign-in it is, it says what the code links:
the provider by the name on its button, and the GitHub name or the address, which breaks over lines and is never cut. Until the
server has said what waits there is no field; a read that failed says why and **Try again** leads to the same waiting code. A step
that ran out says that nothing was linked, and **Start over** leads to the first step.

**A forgotten password** (D-363). Under the password field, where the server can send mail, **Forgot your
password?** goes to `/sign-in/reset` carrying the typed address in memory only; where passwords sign in but
mail cannot be sent, one quiet caption under the buttons says its administrator resets it; with passwords off,
or when the server could not say, nothing. `/sign-in/reset` without a link is the card that asks: an address,
**Email me a reset link**, and the answer is the same whatever the address — *If a password belongs to … a link
is on its way. It works once, for 30 minutes.* — on a card with a settling mark, focus on the sentence, **Send it
again** held for 30 seconds with the seconds counted aloud, **Use another address** and the way back. A wait is
told in minutes from `Retry-After`, an unreachable server is retried with the typing kept, a server that cannot
mail names its administrator, and one that no longer takes passwords says so. The link opens
`/sign-in/reset#<token>`, whose token leaves the address as the page reads it: the address it was made for, two
password fields (one control shows or hides both; named for a password manager, with the address in a hidden
`username` field), the policy's rules ticking as they are met, and **Change password** — the only thing that
spends the link. A password that breaks a rule is said beside its field before the link is touched, and what
only the server knows (the person's name) is said in the same place; two that differ are said under the second.
A change that worked is its own card — *Password changed*, every other session signed out, **Sign in** — which
opens no session, keeps two-step verification on, and hands the address back to the sign-in card under a
confirmation. A person signed in as that address is told before, that the change signs them out here too.

**The letter before a first password** (D-540). `/sign-in/first-password#<token>` is the reset's card and form, for the account
signed in on the browser, whose address it names: *Set a password*, that the way in stays, and that the other sessions are
signed out. Without a session it is *Sign in first*, and the link is opened again after it; a sign-in too long ago is *Sign in
again first*, with the button that signs out; opened once the account has a password it is *This account has a password*; a link
replaced, expired or sent for another account is *This link no longer works*, and names who is signed in. The session stays, and the last card leads to the account.

**The letter to a new address** (D-565). `/sign-in/address#<token>` asks *Is this your new address?* with the address in full, what changes
by it, and **Change my address**, which alone changes it. It names the address that stops working; to an account GitHub or Google alone
signs in to it says that security emails go to the new one and that signing in stays as it is. Done, *Your address was changed* with the
address and **Back to Purlay**. Where that account is not signed in, nobody or somebody else, the card is *Sign in first*: to open the link
where one is signed in, or to sign in here and open it again, that it was not used, and no account or address; **Go to sign in**, or
**Back to Purlay** where somebody is signed in. A link that opens nothing, for whatever reason, is *This link is no longer valid*, and leads to the
account's page, where another is asked for.

**An administrator's link** (D-503). `/sign-in/password#<token>` is the reset's card with its own words, and its form is the
reset's (`choose-password-form.tsx`). For a person with no account: *Create your account*, the server and the address it will
use, their name — what the administrator wrote, theirs to change — and a password; **Create account** makes the account. For
an account there is: *Choose a password*, words that fit a first password and a new one, and that saving signs it out on
every device. Whoever holds the link reads the page before proving anything, so it names neither who made the link nor
whether the account has a password. It opens no session: the last card leads to the sign-in card with the address filled in.
Where somebody else is signed in on the browser the card says who, with a quiet **Sign out of that account**: the page stays,
with its link and what was typed. The last card says so too, and its **Sign in** ends that session first; if it cannot, it says
so and stays. A press ends only the session it named: who is signed in is read again at the press, and somebody another tab
signed in is named and asked about anew.

**Accounts that wait** (D-559). Over the accounts, an administrator chooses whether they are mailed that accounts wait: one box, theirs alone,
changed at once and put back with the reason where the server refuses. It is drawn only where new accounts are asked to wait or one
does; on a server without mail, or for an administrator whose address is not verified, a sentence that says so stands in its place. The page of a person who waits says, once a denial has ended its session, that the
request was not accepted, on which day and by an administrator of which server, never by whom; then **Contact support**, where the server
has an address for it, and **Go to sign-in**. It says it once, on the page that was open: read again, or opened in another tab, it is sign-in.

**Making one** is the console's Users page's (`password-link-dialog.tsx`). **Add a person**, the page's one primary button, asks an address and,
if the administrator has it, a name; **Password link** is in the row's menu of every account that may sign in and does not administer the server.
A row of the Users page draws one act — **Account details**, or **Approve account** and **Deny admission** while it waits, one decision — and the rest are in one **…** menu
named for the person (#3011): the same words, the same questions, the focus back on **…** afterwards. On a phone a waiting account’s **…** stands on the line of the person’s name, its two decisions under it. **Grant administrator access** is
offered as the server says (D-503 §14); where it is off, the reason is under its words, and on a server without mail it is the password the
person has not yet chosen by the link, not the address (#3010).
Both say that the person chooses the password and nobody else sees it, that the link works once within 24 hours, and that it ends one made
before for the address. Whether it will be mailed is said as far as the page knows; the button, **Make link**, promises neither, since the
server decides. Mailed, the dialog says to where and until when. On a server without mail the dialog becomes *Copy the link now*: the link
in a field, **Copy link** with the focus on it, which then says *Link copied*. It is shown this once and kept in no cache or storage, so
**Esc**, **Close** and a press beside the dialog do not lose it: they say that it was not copied and that a new one can be
made, and **Close anyway** leaves it; the browser's Back leaves it unasked. Each refusal has its own sentence: what is wrong with the address beside its field (*An account has this address already* with **Show the account**,
which finds it in the list), the rest over the buttons, the typing kept. Too many in an hour says whether they were the administrator's own or the
address's.

**Open links** stand under the accounts while there are any, and are out of the way while something is typed in the search, five at a time: whose, *New person* where no account is made yet, who made it
and until when, never the link. **New link** makes another in its place — or, where the person has
used the old one meanwhile, says that they made their account and leads to it with **Show the account** — **Withdraw** ends it at once, and the focus goes on to the rest of
the list, or to the page when none is left. A list that did not load says so with **Retry**.

**A link's token** leaves the address as the route is matched, before the page's own code is asked for (`link-door.tsx`: a
sign-in link, the reset's, an administrator's, the setup's address link and a letter's stop link), and is held in memory while the route stands: a page loaded again has lost it, and says
that the link is incomplete, or asks for another.

**Motion on these cards.** A card that replaces another on the same screen — the reset's *ask*, *sent*, *choose* and
*done*, an administrator's link's — steps in from the right, and from the left when it goes back (`duration-step`, as the setup's steps do); a
refusal rises into place (`animate-rise-in`); the mark of a moment that passed settles (`duration-mark`). The card a
person arrives on does not move. Under `prefers-reduced-motion: reduce` none of it is drawn (`ui/motion.ts`); a test
asserts it. The sign-in card has its own (D-434): it rises once on arrival (250ms, its fields ready from the first frame), its
steps cross as above, what is under a longer answer glides, and under reduced motion each is a fade over `duration-calm`.

**Turning on two-step verification first** (D-239). Where the server requires it, a person signed in whose
account has a password and whose second step is off sees, at any address of the application, only a card on
the navigation tone: *Turn on two-step verification* — *This server requires it of every account that signs in
with a password. Turn it on to carry on: you stay signed in.* — then Sessions & account's own card, with no
*Turn off*, and **Sign out**. Nothing of a workspace is drawn and no socket opens. Turned on, the backup codes
are shown once, as on Settings; **Done** reads the identity again and the page the person asked for is drawn,
on the same session, with no sign-in again.

**Single sign-on** (D-200) is the first button where a provider is connected, *Continue with ⟨label⟩* — the
operator's own label, shown as text, or *single sign-on* (*tek oturum açma*) — above GitHub's, as a secondary
button like it, leaving for `/auth/oidc`; the sign-up screen and an invitation page offer it as they offer GitHub
(the invitation page asks for its passport first). A server whose only way in is single sign-on has the button, the
password form and no *not set up* sentence. Two reasons are its own: *`oidc-unavailable`* — "Single sign-on could
not be reached, or did not give an identity this server trusts — wait a moment and try again, and if it stays, tell
whoever runs this server." — and *`email-unverified`* — "This sign-in didn't prove the address is yours, so it can't
open the account that uses it. Sign in the way you did before, or ask for an invitation." (*Bu giriş adresin sana ait
olduğunu kanıtlamadı; bu yüzden o adresi kullanan hesabı açamaz. Daha önce nasıl giriyorsan öyle gir ya da bir davet
iste.*) — one sentence for single sign-on and Google alike, since either refuses by it: the provider did not say the
address is verified, or (Google) the address belongs to an existing account and is not Google's to vouch for. Neither
says which check failed. *Sessions & account* names it under *How you sign in* (*Single sign-on*), and says an emailed link no
longer signs in to that account.

**Google** (D-251) is a button of its own, *Continue with Google* (*Google ile devam et*), marked with Google's
four-colour "G" (the four colours are brand tokens, the same in every theme; nothing is loaded from Google), after
GitHub's and before the email form, leaving for `/auth/google`; the sign-up screen and an invitation page offer it
as they offer GitHub (the invitation page asks for its passport first). A server whose only way in is Google has
the button, the password form and no *not set up* sentence. Its one reason is *`google-unavailable`* — "Google did
not answer. Try again in a moment, or sign in another way." (*Google yanıt vermedi. Biraz sonra yeniden dene ya da
başka bir yolla gir.*); an address Google does not vouch for — unverified, or an existing account's at a domain
that is neither Gmail nor the token's Workspace domain — is the shared *`email-unverified`* above.

**An account the server lets in nowhere** (D-278, #3190) — one that waits for approval, one that was not
admitted, one whose address is still to be verified — is not a sign-in that did not finish. After a right proof
(a password, a passkey, a code, a letter's link or a provider's round trip) the card goes on to the front door,
which says where the account stands, with focus on its heading and the sentence under it read with it; **Sign out**
there is the way back to the card, for another account. Before a right proof nothing of it is told.

**When a GitHub sign-in did not finish**, one sentence says what happened and what to do, above the
button, and never blames the person (D-121). Two are new with D-179 §5. *`signup-closed`* — an
*invite-only* server and no invitation: "This Purlay server makes accounts by invitation only — ask
someone on it for an invitation link." *`email-taken`* — a local account has the address GitHub gave but has not verified it, so GitHub is not
linked to it, and the sentence follows what the screen offers. Where the server sends mail (the email form
is shown): "An account with that email exists, but its address is not verified yet, so GitHub cannot sign
in to it. Sign in with that account's password instead; once the address is verified, GitHub will sign in
to the same account." The only unverified accounts are password accounts made at setup (R30), so the
advice is the password on a server with mail and on one without. Where there is no mail: "… It is a
password account made when this server was set up: sign in with its password. This server sends no email,
so the address stays unverified and GitHub will not sign in to it." Neither sends anyone to Settings, which
has nothing to connect.

**Sign-up** is its own screen at `/sign-up`, at the same width, and only for a server whose policy is
*open* (`AuthMethods.signUp`): *Create your account*, the GitHub button where GitHub is connected, *or*,
where the server sends mail, an email field and **Email me a sign-in link** — the first link spent makes
the account — and *Already have an account? **Sign in***. There is **no password** and no name
field here: the library's password sign-up is closed (D-179 §3), and the name comes from GitHub or is made
(D-138 §5). The sentence under the heading names only the ways this server offers; where there is none and only the administrator
makes accounts, it is the sign-in card’s *Ask this server’s administrator to add you*. Where the server says a password may be
chosen, the letter’s page is headed *Create your account* and says that signing in makes one for the address; where it does not,
the page says nothing of an account. A password is a choice on the page the letter opens (D-540 §9): under **Sign in**, which signs in with
the link alone as ever, a quiet **Choose a password too**, only where the link makes the account, passwords are on and
new accounts wait for nobody's approval. It opens the form of §5's links — *For {address}. You can also do this later in
your settings.* — with **Set password and sign in** and, under it, **Back**, which spends nothing. The
link signs the person in, then the password is set; if that fails they are told *You are signed in as {address}. The
password is not set yet.*, may press **Set password** again, or **Go on without a password**. Somebody who comes by GitHub
or Google meets none of this. On an *invite-only* server the same address shows *Accounts are created by invitation*, *This
Purlay server does not take sign-ups. Ask someone on it for an invitation link, and open the link to make
your account.*, and *Sign in*, with no form and no button. An uninvited address that tries anyway, by a
route this screen does not offer, is told that an invitation is needed to make an account here, with what
to do — ask whoever runs it — never *no such account*.

**An invitation, to a person without an account**, shows the card of §2 (*You have been invited*) and both
ways in: **Continue with GitHub**, *or* an email address and **Email me a sign-in link**, each after the
invitation's passport (§2). This is the one place an *invite-only* server lets an account be made. A person
who has an account is pointed to sign-in with their password, and the invitation waits in the tab.

**A workspace with nobody else in it** says so, where the feed would be: *Only you are here for now*, and
under it *Invite your team and the conversation can start. They sign in with an email link or GitHub.*,
with **Invite people** — the dialog of §2, where mail is connected adding an address field above **Make a
link** and the link beside **Copy**. A send that is refused or fails says so, in words (§2, *By email*), and leaves the
link to copy; nothing says *sent* or *delivered* that was not.

**Native application consent** begins at `/sign-in/native?challenge=…&state=…&platform=…` (D-191).
The browser keeps the question and its display platform in the tab for ten minutes through GitHub,
OIDC and password sign-in. The sign-in page names *Purlay for Mac*, *Purlay for iOS* or *Purlay for
Windows*, as `platform=macos`, `ios` or `windows` says. A link without a recognized platform names *the
Purlay app*: never a Mac, and never words from the address. The consent card names the
application, the signed-in account and the server. Its focused button asks the server for a code,
opens the fixed `purlay://…` callback and shows how to reopen the same code. **Cancel** returns to
Purlay, and **Sign out of this browser and use another account** keeps the question for the next
sign-in. An expired or missing question offers **Go to Purlay**. An application that asked for a
fresh sign-in (`&prompt=login`, D-356) and meets a browser that signed in too long ago gets a card,
*Sign in again to continue*, whose focused **Sign in again** signs this browser out with the question
kept; the person signs in as usual, second step included, and is asked again.

An emailed link can open in another browser. It carries the challenge and state with the token in
the fragment, and the display platform in the query. The browser keeps all three together for
consent, using the consent URL if tab storage is blocked.

**Workspace security** (D-310) uses the existing settings cards, controls and keyboard behavior.
Owners can preview a proposed sign-in, authenticator and session policy, prepare offline recovery,
complete a real test and explicitly apply that tested policy. Administrators can read and preview;
enforcement and policy recovery remain owner actions. Show stale revisions, unavailable rollout
readiness and the next required step without losing the form. Secrets and newly generated recovery
codes are shown once, with explicit acknowledgment before leaving.

A person blocked by policy lands at `/workspace-access?workspace=<slug>`, outside content loaders.
Explain whether sign-in, authenticator enrollment, a fresh code or a new session is needed. Company
employees enroll a workspace authenticator without creating a password. Offer the scoped recovery
alternative, retry for expired or lost challenges, and a safe way to another eligible workspace.
Failing access to one workspace leaves the independent account and other workspaces usable. A guest
keeps the existing channel and post-join history limits through remediation; company-only sign-in
does not apply to guests, while the workspace's MFA and session limits do.

---

## 12. The native client

The macOS application (D-186) implements this document's behaviour — the feed's rules (§6), the thread
panel (§4), the composer (§5), the keyboard model (§7), the required states (§8) — and **departs only where
the platform's own convention is better, each departure written here in the change that makes it**, so the
web is not the only place behaviour is specified. What is decided so far:

- **Layout.** The system split view in place of the rail: one sidebar holding the rail's destinations (inbox,
  open questions, saved, search) above the channels; the content column; and **one inspector** for the thread,
  files, pins and incident panels, one at a time as §2 says. The members list is a popover from the channel's
  header. Window minimum 720 × 480 points.
- **Look.** The system's controls, toolbar, sidebar and sheets, in the system's current design language, with
  the message feed, code blocks and cards drawn in this product's tokens (D-97). Light and dark follow the
  system; there is no theme picker, and no Midnight (D-184).
- **Keys.** Every row of §7 is bound: to a menu command where the platform has one, otherwise in the focused
  list. A bare letter (`R`, `T`, `E`) is never a menu equivalent, so typing in the composer cannot trigger it.
- **Notifications.** What interrupts is what the badge counts (D-148), as a local notice while the
  application is running and not in front, never in Deep Work, never for what was waiting when it opened;
  the Dock badge carries the same count. The application does not receive Web Push, so it is silent when
  quit (`PRD.md` §4).
- **What stays in the browser.** Setting a server up, workspace administration, the audit log, retention,
  exports and the GitHub feeds: the application opens the right page.
- **Signing in** is §11's consent: the application has no sign-in form of its own.


**Questions, decisions and search (D-204).** More → Mark as a question adds a root to open questions immediately. The thread's Question and decision section offers a current channel member an explicit editor: question checkbox, responsible channel member, selected live reply, decision note and optional reference. Visitors read it. Saving preserves the draft on failure; a stale edit shows the latest decision above the draft and requires reviewing that version before retry. Selecting an answer does not resolve the thread. A bounded answer preview links to its original message; deletion hides the preview and a deleted root hides its decision.

Open questions keeps existing unresolved threads and adds explicitly marked roots with no answers. Show switches between all, unanswered and assigned to me; order switches newest/longest waiting. Filters persist in the URL; pagination preserves the chosen order. Rows show ownership and elapsed days. No assignment notification or reminder is sent.

Search keeps words, channel and author in the URL and adds explicit status, question, content, date (whole days in the viewer's time zone, D-224) and repository controls. A filter can be used with no words. Results show selected-answer previews and decision notes with the original root. Saved searches opens a personal list with loading, retry and empty states; a named current search can be saved, revisited or removed, with pagination. Errors retain names and filters. Current visibility is always applied when running the search.

**Search says how many it found** (D-320): *2 results* above the list, announced to a screen reader, or *20 results so far* while there is a further page behind **Load more**; the primary action of the form is **Search**, drawn as the screen's one primary button (`ui/button.tsx`).

On a device with only touch, which has no Enter to name, the field’s hint says where the search looks and nothing of a key. On a phone an Inbox row’s first line is what happened and the time; the channel stands on a line of its own under it, and only a long name takes the first one to a second line.

**Search operators (D-224).** The field takes filters typed with the words: `in:#channel` or `in:@person`, `from:@person` or `from:me`, `has:code`, `has:file`, `is:open`, `is:resolved`, `is:question`, `repo:owner/name`, and `on:`, `before:` or `after:` a `YYYY-MM-DD` day in the viewer's time zone (`after:` starts the next day). Keys ignore case; anything not a known key is words, and `"exact words"` keeps what looks like a filter as words. On Enter — and on any change of a control, which searches with what the field holds — the operators become the controls' own filters and the address keeps those and the remaining words; the field then shows those words, quoting one that would read as a filter. What is typed wins over a control changed with it, and the last of a kind wins. An operator that names nobody, or has a value no filter takes, stays in the words, is searched for as words and is said under the field in a polite status — never silently dropped, never blocking. Too few characters, too many, or an end before the start are said in the field. A *Search operators* disclosure under the field lists them. `/search` and the palette's *Search messages for* read the same operators.


### Shared across conversations (D-306)

Shared on the workspace rail/palette opens Files and Links. Search submits a literal file name or
link title/address; Advanced filters offer a current visible conversation, a person, file kind and
calendar days in the viewer's time zone (the end day is excluded). Filters and tab survive Back/reload.
Each row says who, where and when, reuses authenticated file previews/downloads, and offers Go to
message for its exact conversation or thread reply. Intranet links open as ordinary links; indexing
does not visit them. Only currently readable sources appear, including strict guest join history.

The existing list-screen header, controls and divided list cards adapt to a phone-width column.
Loading, no files/links yet, no matches, older links being added, initial error with Retry and a retained
stale/offline list all explain the next action. Load more is bounded. Source edits and reconnect refresh
the list; hidden/deleted sources disappear at once, and removed content cannot remain in an open
preview. Access changes clear cached content and old in-flight reads before another grant is observed.

## 13. Projects

Purlay Projects is the second product beside chat (D-364). This section is its map: what each screen holds and how it
behaves, in the order a person meets them. Where a rule is shared with the rest of the product it is written once
elsewhere and named here: the rail and the module's sidebar and views bar (§2), the single keys and the focus (§7), the
required states (§8), motion, buttons and finish (§9). What is **not in this release** is not drawn, never as "soon": time
tracking, the Workload view, the Chat link and
templates, settings, backup and import. The Timeline and the Calendar are in
this release, in every project (below).

**Doors.** The rail's **Projects** door (each where the server runs the module) opens the Overview. Under the rail's hairline, while a Projects screen is open,
stand Overview, My work with the person's open items (a neutral chip, none at 0, D-386), No project with its count, Fikirler
(ideas, below) and Search (the palette), in place of chat's places (D-438, D-451); the module's sidebar lists the projects in use (a fold, `+` New project) and the archived ones (D-437). The addresses are `/w/:slug/projects` (Overview), `projects/mine` (My work),
`projects/none`, `projects/new`, `projects/p/:projectId` (a project) and
`projects/i/:itemId` (an item opened in its panel). The old `/w/:slug/issues` address redirects to No project, where every
issue of an earlier release now is an item.

**Items** (`/w/:slug/projects?view=items`, D-550) is the Overview's third view, beside Dashboard and Table: the items of every
project and of none in one list, open ones by due date unless asked otherwise. The head's sentence says how many only once
every page is read; until then it says no number. Five chips (Project, Assignee, Status, Priority, Due date) each open the one
filter card (D-542) on its condition; a condition no chip names is counted on a further chip. Status here is open or all, since
statuses differ from project to project. The **View** menu at the bar's end shows the workspace's saved views (D-547), sets the
order (due date or newest) and saves, renames, shares, moves and deletes the view shown, each offered only to whoever may; a dot
marks a view changed and not saved. Filter, order, view and open item are in the address. A row opens the item in its panel over
the list and closing it gives the row the focus back. **Its rows are chosen as the List's are** (D-563): a box at the start of each, Shift, the same
keys, a held row on a phone, the head's box; a guest has none. The bar has Mark done, Assignee, Status, Priority, Due date, Estimate and Delete for items of any projects
at once, one toast and one Undo for them. Status is off over items of more than one project, and any action none of them takes is off; each says why in its
tip, to a screen reader and when it is pressed. An item of an archived project, and one the person may not delete, is left as it is, named with why and stays chosen.
A row takes a List row's item keys and menu (a right click, Shift+F10 or the menu key), on the rows chosen where it is one
of several chosen, else on that row alone (D-417, D-531): `I` and `1`…`9` change at once, `D` and `W` `P` `A` `G` open one row's
field in its panel, or all the chosen ones' choices; `L` says that labels are changed in the project's own List, and is nobody's
on an item of no project. Over chosen rows all of archived projects an item key says why, as the bar does. The menu has Open, Assign to me, Change due date, Copy and Delete, and no move, duplicate, repeat,
reminder or template, which are the project's own screen's. A held finger on a phone chooses the row, as on the List.
The head's box and Ctrl or ⌘ A choose the rows loaded so far: while there are more, the box says how many and a toast that the rest are not chosen. A further page is read as the list's end comes near; one that fails
leaves the rows read and offers Retry. On a phone a row is up to two lines of the title, then the project, the due day and
who has it. Export is not offered here.

**Fikirler** (ideas, D-450; the product page is `docs/product/ideas.md`). A place of Projects with three
tabs: **Awaiting** (the ideas awaiting a decision, in groups New and Evaluating, a returned Sonra marked "returned from Sonra"),
**Decisions** (Yap, Sonra and Hayır in their groups, each row carrying the first line of its reason) and **From idea to product**
(each idea's six-step trace and the shipped ones by milestone). A row opens the idea's panel (title, author and source, stage,
vote, follow, note, the Impact, Effort and Confidence of its score, notes and history); owners and admins find a decision bar at
its foot (Yap, Sonra with its return in two weeks, one month or three months, Hayır; a reason for Sonra and Hayır and for any
change), and a member finds the sentence that says who decides. **Review** (the head's second button, `?review=1`) covers the
page and walks the awaiting ideas one at a time, in a queue taken as it opens: critical bugs, high bugs, then the oldest; its
card is the idea with its evaluation, its foot the panel's decision bar (Enter saves and goes on) and Skip; a member scores and
skips. Its summary counts what was looked at (Do, Later, No, Skipped) and leads to the Do decisions or back to Awaiting.
**From idea to product** is one ratio bar of the six steps with their counts, then a table in groups (Shipped by release with
its day and each idea's days to it, On the way, Waiting, Stopped, Merged into which idea); beside the open panel a row says its
stage in words. **Capture** is a dialog on a desk (`C`; a title first; Idea or Bug; a bug's severity,
environment, steps, expected and actual) and a sheet on a phone; Enter saves and closes, ⌘/Ctrl Enter saves and keeps it open,
and a title closed unsaved is there again. **Convert** (a Yap with no work; one item or an epic with named sub-items, then
optionally GitHub, D-454) is a three-step dialog. A guest has no place and its address says Fikirler is not open to guests; a
member has the same screens without the decision bar, with the sentence in its place. The rail's count is the owners' and admins'
alone (D-451). Four additions to chat's screens (D-450): the message menu's "Convert to idea" (full members), which saves at once with
Edit and Undo in its toast and becomes "Open idea" on a converted message; the note under that message, the converting person's
alone; a filled New idea, Fikirler's bulb, last in chat's phone header (its people's `+` stays as it is; under 360px it is not drawn, so the channel's name keeps its room); and a "New idea" button
at the head of the phone drawers, under the workspace's band (the drawer still opens on the workspace's name). Both open the capture sheet over the screen they are
on, which stays once it is saved; neither is drawn on a desk, nor for a guest.

**My work** (plan G4, D-386, design spec v1 of 2026-12-09). The work assigned to the person, open, in four sections they
place it in: **To plan** (every new assignment lands there, in due order, with no order of its own), **Do today**, **Do next
week** and **Do later** (each in the person's own order). The placement is private and never changes the due date, which
stays everybody's; Overdue and Today are badges on the due date read by the workspace's day, never sections. *Reminders*, in the
head and on a phone beside the search, opens the person's reminders on items (D-522). A row is the
List's row over an item of any project (key, title, project with its health, status, due, priority). An item moves by a
drag (straight, a drop line, a collapsed or empty section takes it whole, Escape cancels), by **M** (the Move to menu, whose
first line says only the person sees it), by **Alt+↑/↓** one place and across a section's edge (refused in To plan, which
says "Move to a section first"), and on a phone by the row's ⋯ sheet; a move to another section is said with Undo. On a screen of
nothing but touch wider than a phone's, where no pointer shows the quick actions, each row draws that ⋯ at rest, in room of its own,
44 across for a finger, and it opens the same sheet; a section's Add button is drawn at rest too (#2663). A right
click on a row, or Shift+F10 at a desk, opens its menu (D-417): Open, Mark done, Copy ID (an item in no project has none), Copy
link, Copy branch name (as Copy ID), Copy as Markdown (D-524), Remind me… (D-522; in the phone's sheet too) and Move to, which opens the sections as M does; on a row among several chosen, Mark done, Copy IDs and Copy links. ⌘K on a row offers the same, Move to going on to the sections in the palette; the whole key typed finds a row (D-420). The quick
actions are Mark done (the project's first done status), Due date (whose first line says the date changes for everyone on
the project), Move to and Open. Each section has its add line (Enter adds and keeps it open, leaving adds once). A guest
places their own items but changes none, and is told so. **Choosing rows** (a row's box, Space, Shift for a range, Shift+↑/↓,
Ctrl/⌘ A for the focused section's rows shown, Escape to let go, from a row or its box; on a phone a held row or the row's
sheet's Select, then a tap chooses another; D-556)
opens the bar the List has, in the same frame: Mark done, Due date (saying first it changes the date for everyone on the items'
projects) and Move to (saying first only the person sees it); a guest has Move to alone. Only rows drawn are acted on. Done and
due go together, five hundred items in a request (D-511), a move is one bulk placement a hundred items at a time; the bar says a change on its way, one toast says
it with one Undo (a move put back to the sections it left, at their end), and what could not be changed is said as how many of
how many, named, and stays chosen with Retry; items whose answer never came are said to be unknown, and stay chosen too. It is
one view, the List's rows: no saved views, no Board, no Timeline or Calendar of its own. The client reads every page of the open work, up to 1 000 items, and says so when there are more.
**Done lately** (G4.4, D-413) sits under Do later: what the person finished in the last seven days by the workspace's day
(the dashboard's week), newest first, ten rows at most and the rest said as a count; a record, not a section, so a row has no
box, drag or move and opens its item. It folds, the search narrows it, and its loading, failure (with Retry) and emptiness are
said on its own line; with nothing open it stands under "No open items". A row whose item waits on open work carries the
List's **Blocked** chip (lock and word, a count past one), its sentence for a screen reader and the one tooltip naming the
first blocker.
**Its lists** (D-532). Under the head stand *Assigned* (all of the above), *Made by me* and *Following*, links with an address
each (`?list=made`, `?list=following`), so Back returns to the one before; the focus stays on the link pressed. The last two are
one list each, whoever has the item (their face stands between the project and the status, the name its tip), newest made first, open
items first and the done ones behind *Open · Done*, fifty and then *Load more*, which gives its focus to the first row the last
page brings. Their rows, menu, keys, palette and bar are My work's without its sections: no Move to, no `M`, no drag and no
`Alt+↑/↓`; no search either, which would see only the pages read. A done item is read there, not changed. A guest has no *Made
by me*, and *Following* to read. No figure stands beside a list's name: a page read is not a count.

**Overview** (dashboard v1.7, D-375). The head names the workspace's projects, filters them (lead, type, health) and
switches between the **Dashboard** and the **Table**, to the **Weekly review** and to **Export**; New project sits in the
same row; where the title and these do not fit on one row whole, as between a phone's width and a wide desk's, they take the
row under the title, and in a narrow head Export is its glyph, named in a tooltip. The dashboard reads from the top: Portfolio health (a ring and a legend whose rows filter the page), the work
numbers (overdue, due in the next 7 days, finished in the last 7 days, each opening the list of exactly what it counts),
**Needs attention** (late and at-risk projects, worst first), the blocked items, and the recorded week, **What changed**: a
project's changes of health, finishes and moved dates, each written when it happened and never rebuilt. A week that begins
before recording did says it was recorded in part, and a workspace whose time zone is not set reads its days in UTC and tells
its owners and admins once; the zone is set in Settings → General (D-375). When the workspace's day turns at its midnight, the
Overview and My work keep the day before's numbers and rows on screen until the new day's arrive: an open list stays open, and
Escape still gives focus back to the number that opened it (D-422). The **Table** sorts by its headers (health, worst
first and grouped, by default), says how many projects it shows and in which order, and offers the filter that would show
more when nothing matches. The **Weekly review** walks the late and at-risk projects in meeting order: each is marked
discussed and takes a note that stays on this device only. **Export** writes what is on screen as a spreadsheet (separator
chosen, columns chosen), Markdown, a summary copied as plain text, or a print or PDF of the dashboard. Every figure that
is a count of projects or items opens the drill list behind it, each listing exactly what its number counts. A chart draws
itself in once and never again on the same data; under reduced motion it is drawn at once.

**Health says why** (plan G5, design §6.15, §6.31, D-382). A project held by an overdue item of another project (of no project,
or of an archived one) is At risk, its pill **Waiting on a late item** and its Why "*item* waits on *blocker* (*project*), *n*
days late"; one whose current stage (else the project) holds more estimated work than its working time is At risk, **Short of
time**, "Stage “*name*” needs *n* h of work and has *m* h of working time left", the items with no estimate said beside — a
guess warns and never makes a project Late. What one blocked item waits on is said in the quiet ink, never a warning's: the
Why of an On-track row ("Waiting on *blocker* (*project*), due *day*"), a line under a late or at-risk row's Why in the Table,
the phone's cards, Needs attention and the Weekly review ("… 5 days late, via 2 more"), and under a task of Blocked work's
due-first list that waits through others. It is part of the row's description to a screen reader. The sidebar's marks and
a project's head read the same health, without the chains. The recorded week records the date rules alone (D-382).

**A project's screen.** The head holds the name and key, breadcrumb (Active or Archived), lead, due date, current stage,
progress (by items done), the people, Share (copy the project's link), and Edit. Under it the views bar (§2) chooses the
**List**, the **Board** or a saved view, and above the tasks sits **Project in numbers**. The List is a tree: stages and
items to the depth the project's types allow, each row with its status, assignee, priority and due day, folded or opened,
its title and estimate edited in place, its status, priority, assignee and days chosen in place from the panel's own menus
and pickers (D-448, §7),
in **Manual order** by default (dragging an item by its grip, **Alt+↑** and **Alt+↓**, Move up and Move down), or sorted, filtered and grouped
as §7 lists. Sorted, filtered or grouped, none of those changes the manual order the List no longer shows: Move up and Move
down are off with the reason under them, and Alt+↑ or Alt+↓ moves nothing and says the same reason aloud (the Board's cards
likewise). The Board has a column for each status in the project's order, its heading the count, how many cards are
late and their estimated time; cards drag between columns, carried flat and never turned, and collapse to a strip.
**Cards are chosen as rows are** (D-416): ⌘ or Ctrl with a click, Shift with a click for the cards from the last one chosen
in that column, the box in a card's key line (under the pointer, and on every card while any is chosen), the keys of §7, and
on a phone a held card, then a tap. A chosen card is tinted, lined in the check's blue and ticked, and says "selected". The
List's bulk bar acts on them, and a drag of a chosen card carries every chosen card to the column it is let go on, said
once with one Undo.
The Board's **Fields** are chosen in its **Card options**, a card's lines (assignee, due, priority, estimate, sub-items, dependencies,
comments; every priority but none is a badge, as in the List, D-418), kept with the view under the same keys; its **Card options** colour a card's left edge by priority (by status only where
columns are not statuses; neither where the columns already say it; the person's own on the device) and set the density (the view's, the List's too, D-436).
Under "Shown on the card", **This project's fields (n/8)** checks which of the project's fields a card of the view shows (D-457, F7):
none until checked, so a new field starts hidden; Add field for who manages fields. A field or an option another person
makes, renames, orders or deletes shows in an open project at once, with no reload and no change of focus, and an open editor
follows it, saying which option went (D-514; in a workspace that has or had a sign-in policy, or has a company sign-in, at its next reading for now). A card's values stand on one line under its
badges, in the List cell's marks (a choice's dot and name, a person's face, an amount or a day after its glyph, a ticked box as
"✓ <field>"), an empty value taking no room, each field named under the pointer and in the card's name; in a windowed column the
line stays one line and is cut at its edge. **Group** offers **Priority** after Status and Assignee (#2209): a column per
priority in the List's group order, each head the List's priority group pill (Urgent's solid red with "!", the others' bars in
their hue), **No priority** last; a card does not repeat its priority there; a card (or every chosen card) carried to a column
takes that priority through the one change a status drag uses, said with Undo (one already at it is skipped, a guest carries
none); a column's Add makes an item of its priority; hidden columns are kept by the priority's key (`urgent`, `high`,
`medium`, `low`, `none`). Then **Label** (D-528): a column per label of the project in its order and tone, **No label** last, a
card once, under its first label. A card moved to a column takes that label in place of its first and keeps the others (No
label's takes them all off), said with Undo; a column's Add makes an item that wears it; and its menu has **Manage labels…** for
who may manage them. Then the project's single-select fields: a column
per option in its order and tone, **Empty** last; the field is not repeated on the cards; a card carried to a column takes its
option (Empty's clears it), said with Undo, and a column's Add makes an item that holds its option (Empty's, none). By priority, by
label and by a field, a card's **Move to** and the digits are the Board's columns, a hidden one too, and the focus goes with the card; by person
they stay the statuses (D-527).
Choosing rows opens the **bulk bar** (status, assignee or Nobody, due date, priority, move, delete), which says what it changed
and what it refused, with one Undo. A change made to all of them leaves them chosen for the next; one that some were left out of,
a delete too, lets the changed ones go and keeps those left chosen, with Retry, and each of their rows a **Not changed** whose tip,
by the pointer or a Tab from the row, is the reason, for as long as the bar says so (on a screen of nothing but touch the mark is
pressed for it, over a finger's 44, and the item is not opened, #2772). On a phone the bar's ⋯ and Clear draw no tip, which would lie over its other buttons. While it runs the bar says it (*Changing 6 items…*), a screen reader hears it, and its
buttons are faint and do nothing; Retry keeps the focus through it, and once nothing is left the bar's first action has it. **Many items go together** (D-511), five hundred in a request: every row is as asked at once, one
that was refused goes back and is named with why, those of one reason together, and past five hundred the toast says how far it is.
An item somebody else changed meanwhile keeps what they wrote where it is the same field, and is named; so it does in an Undo, which
puts back the rest. An item refused over open work also keeps its line under the row, or on its card, with the way to the blocker and
Finish anyway, as after a change of it alone; where it is the only one left out the toast offers the same, before Undo. The row at the
top of the view stays where it is as such lines come and go above it, counted from where the list stands at that moment, a scroll made by hand just then included. The toast alone is announced. A lost connection is said once, naming the items nobody knows of, and so is a server that failed,
in words of its own; leaving the page asks first while a run is out.
**A delete is not asked about** (D-508): from a row's or a card's menu, the bar, the panel or the
palette the item goes to the trash at once, and the toast names it, says how many went with it and has Undo, which brings all of
it back. **The trash** of a project is behind the project's ⋯, that of the items with no project behind the button at its head
(never a guest's): the last deleted first, each with its key, how many are under it, who deleted it, when, and the days it has left,
**Restore** for whoever may and **Delete for good**, which asks and names it; **Empty the trash** asks with the number of items. An act
the person does not have is not drawn, and a line says who has it. A row that leaves gives its focus to the same act of the next row, else the one before,
else the page's title. An item opened by its link while it is in the trash is said to be there, with Restore or the way to it. At a desk the bar fits its list at every width (D-502): what has no room goes into its ⋯ from the
end (Delete, Move, Due date; on My work Move to, Due date; Priority only in the narrowest list, for a finger or with a hundred
rows chosen), Status, Assignee and Mark done last of all, Clear never, and the toasts go under what it opens, their time standing still until it closes.
With an item's panel open it stands in the middle of what the panel leaves of the list, and goes there only once the mouse that opened the panel has moved. The command palette or the
shortcuts opened over a Projects menu close it.
**A list pasted into an add line** (D-535; a stage's, a section's, a column's, a day's, an item's sub-items) is asked about under the field:
*12 lines pasted. Make 12 items?* with **Make 12** and **Cancel**. Enter is the yes, Escape the no, each printed on its button; typing lets it go, and leaving the line makes nothing and goes on asking.
A list's marks (`-`, `*`, `•`, `1.`, `[ ]`) are taken off, an empty line is none, an indent is no level, and a number that does not count the lines stays
(*3. kat boyası*). A line that is no title is named, over a hundred lines are to be pasted in parts, and neither has anything to press. All are made or none, said once
(*12 items added*) with one **Undo**, which leaves and names what somebody has worked on since. **New item's** window makes one item: it refuses the lines and says where they go.
**An item's context menu** (D-417): a right click on a List row, a Board card or a Timeline row or bar
opens the item's menu at the pointer, and Shift+F10 or the menu key under the focused one — the ⋯'s entries (Open, Assign to me,
Change due date, **Copy**, which holds **Copy ID**, Copy link, **Copy branch name** and **Copy as Markdown** (D-524; listed one by one on a phone, D-529), **Duplicate** and **Duplicate with sub-items** (D-526), Repeat… (D-521), Remind me… (D-522), Save as a template… (D-516), Add sub-item, Move to stage…, Move up, Move down, Delete; a card's Move to; the
Timeline has no Delete), each offered only to who may, a reader having Open, the copies and Remind me… Copy ID copies the item's
key ("Copied OT-1"); an item in no project has none, and no branch name either. Copy branch name copies the key and the title in plain small letters
(`ot-1-raf-montaji`, 60 characters at most); Copy as Markdown the key and title as a heading and the description under it, as the server has them then. Duplicate makes an open copy right after the item, under the same parent, with its words, settings, labels, values and assignee,
and its dates unless they are past; not its comments, links, reminders or repeat. The copy is shown where it landed and said ("KMY-31 made from KMY-7") with **Undo** and **Open**, and what was gone is said too. With
sub-items is there where the item has some, off with its reason past fifty; a stage is its lead's or an admin's to duplicate, and My work has neither. On a List row or a Board card among several chosen it acts on them all: Assign to me, Copy IDs, Copy links, Delete; on one
outside the choice, or chosen alone, it acts on that one and the choice stays. Too long for the room above and below, the menu goes beside what it opens from
and moves up until it is seen whole; where no window holds it, its edge says there is more (D-529). Escape
gives the focus back to the item. An item that leaves the view while its menu, a picker that menu opened, its sheet or the bar's
menu for it is open (deleted by someone else, filtered out) closes it, and the focus goes to the next item still drawn, else the
one before (a card's own column first), else the page's heading, never the page, said politely as "That item was removed"; what
the person chose themselves is not said as removed, but keeps the same place; a dialog left open over it gives the focus there once it closes. With no menu open,
the row or card in focus that somebody else takes away is said once by its key, as the focus moves: "IZM-3 was removed", "IZM-3 no longer matches the filters",
"IZM-3 is no longer in this view", in My work "IZM-3 is no longer among your open items". The last item of a view is said too, as the screen that says there is none takes the view's place, and the
page's heading takes the focus (#2992). A field, a link and a stage's heading keep the browser's own menu, and a long press on a touch
screen keeps what it does (on a phone the List chooses the row, D-415). The entries are one list (`item-actions.ts`) that every
item menu draws from. **⌘K on an item** (D-420): with a row, card or bar focused, items chosen or an item open in the panel, the
palette's first group is "Actions for KMY-7" (or the bar's "2 selected"), the same list: an action that is off stays, dimmed,
with its reason. Move to stage… goes on to the stages in the palette, the current one checked, Backspace or Esc going back. In a project
whoever may edit has the item's fields there too, which no menu has (D-531): Status…, Priority…, Assignee… and Labels… go on to their choices, what the
item is checked, a label put on or taken off; Estimate… opens the panel's field for one item,
and for the rows chosen goes on to a typed value (`2sa`, `30dk`, `1:30`; nothing or `0` is No estimate; words that are no estimate
say why, to a screen reader too; over several of which any has an estimate, an empty field's No estimate waits for an arrow or a press, D-531), which the bar's Estimate opens too (in a project from its "⋯" at every width; in the Overview on the bar, the first to go into "⋯"). Each is said with Undo as the mouse's. An
item's key typed (`KMY-7`, or `7` here) offers Open and its actions whatever else matches. An action runs once the palette has
closed, from the item. An empty project offers only its search and its one **New item**; **New item** is a
split where the project has two types or more. **No project** is the same List for the items that belong to none, with its
own add line; an item moved into a project lands as the destination's first plain type (a container as its first container type), in its first status of the item's open or done kind, with no parent; the panel closes, and the toast names both, with **Open** to it there. Until the move is answered the item stays in its panel; after it, Back goes to where the panel was opened from, never to an address that names the item here. A delete is the same: until it is answered the item, and what is under it, is not said to be missing though the project is read without it; after it, the panel closes and Back goes to where it was opened from. A delete refused leaves the item as it was. A move whose answer is lost is read again, and said as what the server holds: moved, or not saved; where that cannot be read either, that it is not known. So is a delete whose answer is lost, by asking the trash: the item there, it is said as any other delete, with Undo; not there, that it was not deleted; no answer, that it is not known. A delete of an item somebody else deleted meanwhile says in one sentence that it was already gone, and closes its panel. A move refused with no reason is said as a blocked item's only of an item that is blocked, else as any refusal.

**The item panel** opens beside the List or Board (over the page on a phone) and is its own address. It holds the title,
Type, Status, Assignee, Priority, Start, Due, Estimate, Stage and the project's place for it (Move to project, Move
under…), its description in markdown, written formatted with Chat's editor and a toolbar while it is written (D-384),
**Sub-items** with their progress, **Dependencies**, **Activity** and **Comments**, with **Follow** at its head. Escape or a
click on the view's empty space closes it (a row or a card opens its item instead; an open add row takes that click first).
To a screen reader it is complementary content beside the page and a dialog over it, its item's title the heading its
sections are under; a date and an estimate are named with all they show, and the comment box is a text box that opens a
list of people, as Chat's composer is (D-110 §8).
A day (Due, Start) is picked from a month grid with Today, Tomorrow, Next week and No date, typed as 24.12, today marked,
the days from start to due drawn, and a start after the due date refused in place. A typed day left by a press outside is
saved before what the press does, so the form sent or the panel closed by that press has it, and the picker closes even where
the pressed part keeps the press to itself; a finger that scrolls presses nothing, and Escape puts the day back. The same picker is every day of
Projects: a project's start and due date in New project and Edit (shown with the year), the bar's Due date for chosen rows
and the filter card's Before… and Date range…, whose first day after the last is refused the same way. The bar's picker shows no
day chosen and takes a typed day by Enter only; a filter's No date is Clear day, and a Date range… with one day says to pick both
(D-456). A field saves where it is changed; a change someone else made while it was being edited is
shown with **Use mine**. A description that gave way is offered in a toast with the first words of its text; where two of one item
begin alike, each shows its words from where they part, marked as cut at the start, and below 900 wide the offers of one item share
one card with **Next (1 of 3)**, so the field stays in sight (#2590, #2591). **J** and **K** walk the view's order. A comment mentions people (at most twenty), may be edited by its
author and is deleted for good; a follower is told of comments and of the item being finished or reopened. The item's
**Discuss** thread is not in this release.

**Dependencies** (D-378). Three lists, **Blocked by**, **Blocks** and **Related**, across projects and for items in no project;
**Add link** finds an item by its key or title among this project's items and, in other projects, by an exact key or among the
newest items of the workspace (it has no search across every title of another project: a no-match line says where it looked
and asks for the key), and says why a candidate cannot be linked (itself, already linked, holds or is under it). A link that
would close a circle is refused with the circle named, item by item, each holding up the next and the last the first. An item
whose blocker is open wears the **Blocked** chip (naming the blocker, and how many more), is filtered by **Blocked only**
(kept in the address as `?blocked=1` and in a saved view), and **cannot be finished**: the refusal says which item waits. Only
the lead of the project it is in, an owner or an admin can **Finish anyway**, with a reason of up to 500 characters; the refusal
offers "or remove the link" only to who may remove every blocking link involved, the lead of each project it joins, an owner
or an admin. Whose say it is does not change when the item is moved, and moving a blocked open item to another project belongs
to its own project's lead, an owner or an admin (the toast says who may, and when nobody does). Removing a blocking link
belongs to the lead of each project it joins (one lead when both ends are in one project), an owner or an admin; a member who
may not sees a lock on the link that says who may, and sends nothing. A related link stays any member's. A guest reads
dependencies and changes none. On the Overview, **Blocked work** counts the open tasks that wait, by project, and its drill
lists them due first, a hundred at a time, saying how many of the total it shows until **Load more** has reached them all.

**New project** offers a template (**Staged delivery**, **Software team**, **Simple list** or **Blank**, each said in a line, as
`new-project-dialog.tsx` draws them), a name, a lead and dates, in one dialog; the key is made from the name, and **Edit
project** changes the name, key, lead, dates and the list's types and statuses. **Software team** brings the field
Environment, **Staged delivery** Waiting for and Document link, and the other two none (D-523). A template the workspace saved itself is not
offered yet. An archived project is read, never changed, until restored.

**Buttons and states.** A primary action that takes more than a moment shows its wait after 200 ms, turns green with what it
made for a moment and offers *Try again* on a refusal (D-380). **Under a finger or a pen a menu opens on the tap, not at the press** (`ui/menu-trigger.tsx`): the tap that opens it never chooses from it, and a scroll or a held finger opens nothing; a mouse and the keyboard open it as before. A disabled primary is grey; a secondary (white) button under the pointer takes `button-secondary-hover`, a lighter step than the ghost's `button-hover` in light (D-435). A control is pressed over at least 32 at a desk and a finger's 44 on a phone (WCAG 2.5.8, D-444): one drawn smaller (a small button's 28, a segment, a link in a line of words) keeps its look and its press area is grown round it, never onto a neighbour. A word in a sentence and rows stacked with no room between them keep their own (2.5.8's inline and spacing cases); a small button drawn as it is is named with why (`press-areas.test.ts`). The rows of Projects' menus and of its date and place pickers are drawn 44 high in a narrow window and, at every width, where the pointer is a finger; so are, for a finger, the fields that search in the pickers and the link search, and the rows a link search or an @ finds. Loading shows a skeleton of the
screen's own shape (a tree's indentation, a board's columns, the dashboard's cards); nothing shifts when data arrives. A
project's screen waits as its head's lines, the views bar and toolbar, the summary's frame and the view's skeleton, and an item
arriving open waits as the panel's shape; each panel section waits at the height of its emptiest form (D-441). A project's
reads are asked for as its route is matched, so a cold load usually draws the project itself, and its waiting head draws only
the places the overview's row already says it has (D-447). An error says
what failed, in the words of whose failure it was (the server's *on our side*, the connection's only when the request did not
reach the server), with **Retry**: the primary unless the surface already shows one, then the secondary (D-441); a failed
request names its *Request ID*. An error takes the place of content only where nothing is held or the answer refuses the right
to it: what a later read could not bring, on the network or the server, stays and is read again (D-515), the project's screen saying
so once a second read in a row has failed. Empty is said once
with its one action.

**Keyboard.** One Tab stop for each list (the rail, the sidebar, the views bar, the List, the Board's columns); the single keys are
§7's. Every pointer action has a key; drag has Alt+arrows and the item menu's Move up and Move down.

**Narrow.** On a phone the sidebar is a drawer, the views bar a strip that scrolls sideways, the panel covers the page and
its Back returns to it, the bulk bar is a sheet along the foot with the touch height (the List's has Priority, Due date, Estimate, Move and Delete in its ⋯) and the toasts stand above it while it is up, controls are pressed over the touch height (a panel's field row is drawn at it) and the Overview shows its
short labels (*Review*, *Last 7 days*). Nothing needs a hover.
