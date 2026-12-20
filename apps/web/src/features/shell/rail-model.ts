/**
 * The rail's rule (D-438, amending D-437), as data: every running module's door, then under the hairline the places of the
 * one module that is open, and only its. Pure, so the rule is read and tested apart from drawing; nothing here names a module:
 * the manifests say which entry is a door and which opens the palette.
 *
 * - **Which module is open**: the module whose screen the address is; on the core's front door, the module whose door it is;
 *   on any other core screen (Settings, Updates), the module whose door is the core's front door (chat's), as v0.14.0 drew
 *   it, and none where no module's is: there the rail holds its doors and the core's Updates alone. Only a module's own
 *   screen marks its door.
 * - **Which place is current**: the one on the address's route whose query the address has (Mentions, a view of the inbox),
 *   else the one on that route with no query of its own; a place stands for the routes it names too (`alsoOn`).
 * - **Who sees a place**: a place a manifest keeps to full members (`fullMembers`) is not drawn for a guest (D-451).
 */
import type {
  ModuleManifestOf,
  RailEntry,
  RailPaletteEntry,
  RailPlaceEntry,
} from '../../modules/registry';
import { moduleOf, type RouteName } from '../../router/routes';

type RailItem =
  | { readonly kind: 'place'; readonly entry: RailPlaceEntry; readonly current: boolean }
  | { readonly kind: 'palette'; readonly entry: RailPaletteEntry };

export interface RailDoor {
  readonly module: string;
  readonly entry: RailPlaceEntry;
  /** A screen of the module is open: the door is marked (`aria-current="true"`) and carries the tint. */
  readonly here: boolean;
}

export interface RailModel {
  readonly doors: readonly RailDoor[];
  /** The module whose places stand under the hairline, or null where none does (a core screen with no front-door module). */
  readonly open: string | null;
  /** The open module's places, in its manifest's order. */
  readonly places: readonly RailItem[];
}

/** The address as the rail reads it: the route's name and the query (`?category=mentions` or empty). */
export interface RailAddress {
  readonly route: string;
  readonly search: string;
}

/** The core's front door: the module whose door it is (chat's) holds the rail's places on a core screen too. */
const FRONT_DOOR = 'workspace';

const isPlace = (entry: RailEntry): entry is RailPlaceEntry => 'route' in entry;
const isDoor = (entry: RailEntry): entry is RailPlaceEntry => isPlace(entry) && 'door' in entry;
const queryOf = (entry: RailPlaceEntry): string | undefined =>
  'search' in entry ? entry.search : undefined;
const standsFor = (entry: RailPlaceEntry, route: string): boolean =>
  entry.route === route || ('alsoOn' in entry && entry.alsoOn.includes(route as never));

/** The one current place among those drawn, by the rule above; null when none is. */
const currentOf = (
  places: readonly RailPlaceEntry[],
  address: RailAddress,
): RailPlaceEntry | null => {
  const onRoute = places.filter((entry) => standsFor(entry, address.route));
  const query = new URLSearchParams(address.search).toString();
  return (
    onRoute.find((entry) => queryOf(entry) !== undefined && queryOf(entry) === query) ??
    onRoute.find((entry) => queryOf(entry) === undefined) ??
    null
  );
};

/** The module whose screen the address is, among those that run, or null on a core screen. */
const ownerOf = (modules: readonly ModuleManifestOf[], route: string): string | null => {
  const owner = route === 'notFound' ? null : moduleOf(route as RouteName);
  return modules.some((module) => module.id === owner) ? owner : null;
};

/** Who the rail is drawn for: a guest is shown no place a manifest keeps to full members (D-451). */
export interface RailViewer {
  readonly guest: boolean;
}

const MEMBER: RailViewer = { guest: false };

const shownTo = (entry: RailEntry, viewer: RailViewer): boolean =>
  !viewer.guest || !('fullMembers' in entry && entry.fullMembers);

export const railOf = (
  modules: readonly ModuleManifestOf[],
  address: RailAddress,
  viewer: RailViewer = MEMBER,
): RailModel => {
  const doors = modules.flatMap((module) => {
    const door = (module.rail as readonly RailEntry[]).find(isDoor);
    return door === undefined ? [] : [{ module, door }];
  });
  const here =
    ownerOf(modules, address.route) ??
    doors.find(({ door }) => door.route === address.route)?.module.id ??
    null;
  const open =
    doors.find(({ module }) => module.id === here) ??
    doors.find(({ door }) => door.route === FRONT_DOOR);
  const entries = open === undefined ? [] : (open.module.rail as readonly RailEntry[]);
  const under = entries.filter((entry) => !isDoor(entry) && shownTo(entry, viewer));
  const current = currentOf(under.filter(isPlace), address);
  return {
    doors: doors.map(({ module, door }) => ({
      module: module.id,
      entry: door,
      here: module.id === here,
    })),
    open: open?.module.id ?? null,
    places: under.map((entry): RailItem =>
      isPlace(entry)
        ? { kind: 'place', entry, current: entry === current }
        : { kind: 'palette', entry },
    ),
  };
};
