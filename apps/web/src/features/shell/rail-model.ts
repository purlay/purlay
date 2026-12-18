/**
 * The rail's rule (D-437), as data: each running module's door with its places under it, open while one of its screens is (one
 * module at a time, an accordion), and the places every module shares at the foot. Pure, so the rule is read and tested apart
 * from drawing; nothing here names a module: the manifests say which entry is a door, which is shared and which opens the
 * palette.
 *
 * - **Which group is open**: the module whose screen the address is; on the core's front door, the module whose door it is;
 *   on any other core screen (Settings, Updates), the first module with a door, the same rule by which the sidebar chooses its
 *   column there. Only a module's own screen marks its door.
 * - **Which place is current**: the one on the address's route whose query the address has (Mentions, a view of the inbox),
 *   else the one on that route with no query of its own; a place stands for the routes it names too (`alsoOn`).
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

export interface RailGroup {
  readonly module: string;
  readonly door: RailPlaceEntry;
  /** Its places, drawn under the door only while it is open. */
  readonly items: readonly RailItem[];
  readonly open: boolean;
  /** A screen of the module is open: the door is marked (`aria-current="true"`) and carries the tint. */
  readonly here: boolean;
}

interface RailSharedPlace {
  readonly module: string;
  readonly entry: RailPlaceEntry;
  readonly current: boolean;
}

export interface RailModel {
  readonly groups: readonly RailGroup[];
  readonly shared: readonly RailSharedPlace[];
  /** Whether one of the places drawn is the current page: the rail's one Tab stop is then that place, else the open door. */
  readonly current: boolean;
}

/** The address as the rail reads it: the route's name and the query (`?category=mentions` or empty). */
export interface RailAddress {
  readonly route: string;
  readonly search: string;
}

const isPlace = (entry: RailEntry): entry is RailPlaceEntry => 'route' in entry;
const isDoor = (entry: RailEntry): entry is RailPlaceEntry => isPlace(entry) && 'door' in entry;
const isShared = (entry: RailEntry): boolean => isPlace(entry) && 'shared' in entry;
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

/** A module's entries that sit under its door: its places and its palette, neither the door nor a shared place. */
const underDoor = (module: ModuleManifestOf): readonly RailEntry[] =>
  (module.rail as readonly RailEntry[]).filter((entry) => !isDoor(entry) && !isShared(entry));

export const railOf = (modules: readonly ModuleManifestOf[], address: RailAddress): RailModel => {
  const doors = modules.flatMap((module) => {
    const door = (module.rail as readonly RailEntry[]).find(isDoor);
    return door === undefined ? [] : [{ module, door }];
  });
  const here =
    ownerOf(modules, address.route) ??
    doors.find(({ door }) => door.route === address.route)?.module.id ??
    null;
  const open = here ?? doors[0]?.module.id ?? null;
  const openPlaces = doors
    .filter(({ module }) => module.id === open)
    .flatMap(({ module }) => underDoor(module).filter(isPlace));
  const sharedPlaces = modules.flatMap((module) =>
    (module.rail as readonly RailEntry[])
      .filter((entry): entry is RailPlaceEntry => isPlace(entry) && isShared(entry))
      .map((entry) => ({ module: module.id, entry })),
  );
  const current = currentOf([...openPlaces, ...sharedPlaces.map(({ entry }) => entry)], address);
  return {
    groups: doors.map(({ module, door }) => ({
      module: module.id,
      door,
      open: module.id === open,
      here: module.id === here,
      items: underDoor(module).map((entry): RailItem =>
        isPlace(entry)
          ? { kind: 'place', entry, current: entry === current }
          : { kind: 'palette', entry },
      ),
    })),
    shared: sharedPlaces.map(({ module, entry }) => ({
      module,
      entry,
      current: entry === current,
    })),
    current: current !== null,
  };
};
