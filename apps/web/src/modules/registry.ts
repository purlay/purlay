/**
 * The modules this client knows (D-250, `docs/MODULES.md` §6): the one list the router, the outlet, the rail, the
 * palette, the shortcuts and the settings read. A module is here when its manifest is; the server's own list of
 * what it runs (`MODULES` in the session) then decides which of them are drawn.
 */
import { AUDIT_ACTIONS, CORE_AUDIT_ACTIONS, type AuditAction, type UserRole } from '@purlay/types';
import { chat } from '../features/chat/manifest';
import { projects } from '../features/projects/manifest';
import type {
  ModuleAdministration,
  ModuleManifest,
  ModuleMessageAction,
  ModuleNotice,
  ModulePhoneCreate,
} from './manifest';

export const MODULES = [chat, projects] as const;

export type ModuleManifestOf = (typeof MODULES)[number];
export type ModuleId = ModuleManifestOf['id'];

type Intersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (
  value: infer Both,
) => void
  ? Both
  : never;

/** Every module's routes in one record: the names and the patterns the router's table is made of. */
export type ModuleRoutes = Intersection<ModuleManifestOf['routes']>;

/** The manifests of the modules a server runs, in the registry's order. */
export const running = (modules: readonly string[]): readonly ModuleManifestOf[] =>
  MODULES.filter((module) => modules.includes(module.id));

/** A module that draws a sidebar of its own. */
type WithSidebar = ModuleManifest & { readonly sidebar: NonNullable<ModuleManifest['sidebar']> };

const withSidebar = (module: ModuleManifest | undefined): WithSidebar | null =>
  module?.sidebar === undefined ? null : (module as WithSidebar);

/**
 * Whose sidebar the column draws (design §6.10, D-376), given the module whose screen is open (`null` for a core screen): that
 * module's declaration, when it has one; on a core screen, that of the first running module with a door, in the registry's
 * order. `null` leaves the column as it has always been: chat's lists, each drawn only where chat runs (chat, the first door,
 * declares none). No module is named here.
 */
export const sidebarModule = (
  owner: string | null,
  modules: readonly string[],
): WithSidebar | null => {
  const run: readonly ModuleManifest[] = running(modules);
  // An address of a module that is not run here is not found, and is drawn beside what the server does run.
  const owned = run.find((module) => module.id === owner);
  if (owned !== undefined) return withSidebar(owned);
  return withSidebar(run.find((module) => module.rail.some((entry) => 'door' in entry)));
};

/** What the modules a server runs say of the notices they write to the core's inbox, by kind (D-286). */
export const noticesOf = (modules: readonly string[]): Readonly<Record<string, ModuleNotice>> =>
  Object.assign({}, ...running(modules).map((module) => module.notices)) as Readonly<
    Record<string, ModuleNotice>
  >;

/** Whether anything running writes this person notices, and so whether they are offered the place that lists them. */
export const hasNotices = (modules: readonly string[], role: UserRole): boolean =>
  Object.values(noticesOf(modules)).some(
    (notice) => notice.for !== 'admins' || role === 'owner' || role === 'admin',
  );

/** The sections the modules run here add to the server's administration, in the registry's order. */
export const administrationOf = (modules: readonly string[]): readonly ModuleAdministration[] =>
  running(modules).flatMap((module: ModuleManifest) => module.administration ?? []);

/** A module's item in a chat message's menu, by the module's id. */
export interface MessageActionOf {
  readonly module: string;
  readonly action: ModuleMessageAction;
}

/**
 * What the modules run here add to a chat message's More menu (D-460), in the registry's order; a guest is offered none of a
 * module's that is for full members, and a message not in a public channel none that is for public channels. No module is
 * named here.
 */
export const messageActionsOf = (
  modules: readonly string[],
  guest: boolean,
  publicChannel: boolean,
): readonly MessageActionOf[] =>
  running(modules).flatMap((module: ModuleManifest) => {
    const action = module.messageAction;
    if (action === undefined) return [];
    if (guest && action.fullMembers === true) return [];
    if (!publicChannel && action.publicChannelsOnly === true) return [];
    return [{ module: module.id, action }];
  });

/**
 * What the person can make from anywhere on a phone (D-450): the first module run here that declares it, unless it is for full
 * members and the person is a guest. One at most, because chat's header has room for one filled button. No module is named
 * here.
 */
export const phoneCreateOf = (
  modules: readonly string[],
  guest: boolean,
): ModulePhoneCreate | null => {
  const manifests: readonly ModuleManifest[] = running(modules);
  for (const module of manifests) {
    const create = module.phoneCreate;
    if (create === undefined) continue;
    if (guest && create.fullMembers === true) continue;
    return create;
  }
  return null;
};

/** The kinds of notice that name the person, of the modules a server runs: what the inbox's Mentions asks Updates for. */
export const mentionKindsOf = (modules: readonly string[]): readonly string[] =>
  Object.entries(noticesOf(modules))
    .filter(([, notice]) => notice.mention === true)
    .map(([kind]) => kind)
    .sort();

/** A place a manifest puts on the rail, its route as the literal the manifest spells, so the rail's links are checked against the route table. */
export type RailEntry = ModuleManifestOf['rail'][number];
/** A rail entry that is a route: a door or a place. */
export type RailPlaceEntry = Extract<RailEntry, { readonly route: string }>;
/** A rail entry that opens the command palette. */
export type RailPaletteEntry = Extract<RailEntry, { readonly opens: 'palette' }>;

/**
 * The audit actions a reader of the trail may filter by: the core's and those of the modules the server runs, in the
 * order the wire lists them (D-265). A module that is not run offers none: its rows may still be on the trail, and show
 * as they are, but nobody is invited to narrow to something this server cannot do now.
 */
export const auditActionsOf = (modules: readonly string[]): readonly AuditAction[] => {
  const offered = new Set<AuditAction>([
    ...CORE_AUDIT_ACTIONS,
    ...running(modules).flatMap((module) => module.auditActions),
  ]);
  return AUDIT_ACTIONS.filter((action) => offered.has(action));
};
