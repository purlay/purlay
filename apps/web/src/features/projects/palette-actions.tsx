/**
 * The palette's item actions (D-420): what can be done to the item in focus, or to the items chosen, offered as the palette's first
 * group from the one list every item menu draws from (`item-actions.ts`, D-417), so an action is named, ordered, keyed, offered and
 * refused there as it is in the menus, and does what they do.
 *
 * - **The places publish, the palette asks.** A List, a Board, a Timeline, the item panel and My work each publish while they are
 *   drawn what they would offer for an ask (`usePaletteActions`); the projects palette source asks them when the palette opens and
 *   as it is typed into (`paletteGroups`). The runs stay the places' own, held where they outlive the palette, so an Undo pressed
 *   later reads the project as it is then.
 * - **Whom it is for** is decided from what had the focus when the palette opened: the row, card or panel it was in (`held`), else
 *   the items chosen, else the item open in the panel. Held among several chosen, it is for them all; held outside the choice, for
 *   that item alone, as a context menu decides (`chosenSubject`).
 * - **An item's key typed** (`KMY-7`, or `7` on its project's screen) finds it among the items the screen holds, and offers Open and
 *   its actions, shown whatever else the words match.
 * - **Move to…** goes on to its choices in the palette (`PaletteStep`), the ones its picker offers, chosen with the same move.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { itemKeyOf, parseItemKey, type SnapshotItem } from '@purlay/types';
import type { Translate } from '../../i18n/types';
import type { PaletteItem, PaletteStep } from '../palette/rank';
import type { ItemAction, ItemActionId } from './item-actions';
import { WorkGlyph } from './parts/work-glyph';
import type { Place } from './project-work';

/** What the palette asks a place: what had the focus when it opened, and what is typed. */
export interface PaletteAsk {
  readonly from: Element | null;
  readonly query: string;
}

/**
 * How sure a place is that its subject is the one meant: the focus was in it, items are chosen in it, an item is open in its
 * panel. The surest wins; an item found by its key is offered beside it.
 */
export const WEIGHT = { held: 3, chosen: 2, open: 1 } as const;

/** One subject's actions, as the palette draws them: a section under its heading. */
export interface ActionGroup {
  /** The section's id: the subject's, so the palette draws one section a subject. */
  readonly id: string;
  readonly heading: string;
  readonly weight: number;
  /** Found by its key: shown whatever is typed, and offered beside the subject in focus. */
  readonly found: boolean;
  readonly itemIds: readonly string[];
  readonly actions: readonly ItemAction[];
  /** The actions that go on to a second list in the palette, in place of their own picker. */
  readonly steps: Partial<Readonly<Record<ItemActionId, PaletteStep>>>;
  /** A quiet second line at an action's end: Open says the title of the item a key found. */
  readonly hints?: Partial<Readonly<Record<ItemActionId, string>>>;
}

type Provider = (ask: PaletteAsk) => readonly ActionGroup[];

/** A place's publication: what it would offer, read when asked, so it is always the place's latest. */
interface Published {
  readonly current: Provider;
}

const providers = new Set<Published>();
const listeners = new Set<() => void>();
// A new list whenever a place starts or stops publishing: the palette source's snapshot.
let published: readonly Published[] = [];

const changed = (): void => {
  published = [...providers];
  for (const listener of listeners) listener();
};

/** Publishes, while the calling place is drawn, what it would offer the palette for an ask. */
export const usePaletteActions = (provider: Provider): void => {
  const latest = useRef(provider);
  useEffect(() => {
    latest.current = provider;
    // The place drew anew (an item gone, a choice changed): an open palette asks again. Only an open palette listens, so a
    // place drawing with the palette shut costs nothing.
    if (listeners.size > 0) changed();
  });
  useEffect(() => {
    const entry = {
      get current(): Provider {
        return latest.current;
      },
    };
    providers.add(entry);
    changed();
    return (): void => {
      providers.delete(entry);
      changed();
    };
  }, []);
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return (): void => {
    listeners.delete(listener);
  };
};

/** The places publishing now: a new list whenever one starts or stops. */
export const publishedNow = (): readonly Published[] => published;

/** The places publishing now, drawn anew as one starts or stops: what the palette source asks. */
export const usePublishedPlaces = (): readonly Published[] =>
  useSyncExternalStore(subscribe, publishedNow, publishedNow);

/** What the palette offers for an ask: an item found by its key, then the surest subject in focus (unless it is that item). */
export const paletteGroups = (
  places: readonly Published[],
  ask: PaletteAsk,
): readonly ActionGroup[] => {
  const all = places.flatMap((place) => place.current(ask));
  const found = all.find((group) => group.found);
  const subject = all
    .filter((group) => !group.found)
    .reduce<ActionGroup | undefined>(
      (best, group) => (best === undefined || group.weight > best.weight ? group : best),
      undefined,
    );
  const same =
    found !== undefined && subject?.itemIds.length === 1 && subject.itemIds[0] === found.itemIds[0];
  return [
    ...(found === undefined ? [] : [found]),
    ...(subject === undefined || same ? [] : [subject]),
  ];
};

const reasonOf = (action: ItemAction | undefined): string | null =>
  action === undefined || action.state.on ? null : action.state.reason;

/**
 * A subject's actions as palette rows. An action off for a reason says it at its end; two or more in a row off for the same reason
 * say it once, on the last of them, as a menu's note under them does (`ItemActionEntries`), each still naming it for a screen
 * reader. Each runs once the palette has gone, from the item, or, for what opens a field, in place of the focus going back to it;
 * Move to… goes on to its choices. An action's key is shown as `shown` says: a single key is not while they are off (D-453).
 */
export const groupRows = (
  group: ActionGroup,
  shown: (shortcut: string) => string | undefined,
): readonly PaletteItem[] =>
  group.actions.map((action, at): PaletteItem => {
    const reason = reasonOf(action);
    const step = group.steps[action.id];
    const hint = group.hints?.[action.id];
    const shortcut = action.shortcut === null ? undefined : shown(action.shortcut);
    return {
      // What a key found opens is the item itself: the find's hit of that item is not offered a second time (`item:`).
      id:
        group.found && action.id === 'open'
          ? `item:${group.itemIds[0] ?? ''}`
          : `action:${group.id}:${action.id}`,
      group: 'actions',
      section: { id: group.id, label: group.heading },
      label: action.label,
      glyph: 'confirm',
      tile: <WorkGlyph name={action.glyph} />,
      recency: '',
      ...(hint === undefined ? {} : { hint }),
      ...(shortcut === undefined ? {} : { shortcut }),
      ...(action.keywords === undefined ? {} : { keywords: action.keywords }),
      ...(action.state.on
        ? {}
        : {
            off: {
              reason,
              said: reason === null || reasonOf(group.actions[at + 1]) !== reason,
            },
          }),
      ...(action.danger ? { danger: true } : {}),
      ...(action.id === 'open' || step !== undefined ? {} : { runs: true }),
      ...(group.found ? { always: true } : {}),
      ...(step === undefined ? {} : { step }),
      // Run once the palette has gone, as a menu's are: from the item, or in place of its focus for what opens a field.
      ...(step === undefined ? { after: action.afterClose ? 'close' : 'return' } : {}),
      run: action.run,
    };
  });

/** The item whose row or card had the focus, by the attribute it carries (`data-item-id`; My work's `data-item`). */
export const heldItemId = (from: Element | null, attribute: string): string | null =>
  from?.closest(`[${attribute}]`)?.getAttribute(attribute) ?? null;

/** Whom a view's actions are for: the item held, or the items chosen with it, else the items chosen; null for nobody. */
export const viewSubject = (
  held: string | null,
  chosen: ReadonlySet<string>,
): { readonly ids: readonly string[]; readonly weight: number } | null => {
  if (held !== null)
    return {
      ids: chosen.size > 1 && chosen.has(held) ? [...chosen] : [held],
      weight: WEIGHT.held,
    };
  if (chosen.size > 0) return { ids: [...chosen], weight: WEIGHT.chosen };
  return null;
};

/** The number of the item a query names in a project: its key (`KMY-7`, any case), or its number alone (`7`); else null. */
export const numberNamed = (query: string, projectKey: string): number | null => {
  const words = query.trim();
  // As a key's number is written: no leading zero, so `08` names nothing, as `DAI-08` does not.
  if (/^[1-9]\d{0,8}$/.test(words)) return Number(words);
  const key = parseItemKey(words);
  return key?.projectKey === projectKey ? key.number : null;
};

/** What a project's place needs to say Move to…'s choices in the palette. */
interface PlaceStepInput {
  readonly item: SnapshotItem;
  readonly projectKey: string;
  readonly title: string;
  readonly outLabel: string;
  readonly places: () => readonly Place[];
  /** The move its picker makes: under a place, or out of every one (`null`). */
  readonly onMove: (parent: SnapshotItem | null) => void;
}

/**
 * Move to…'s choices, its picker's (`place-picker.tsx`): the way out of every place first, then the places in the plan's order,
 * the one the item is in checked; choosing that one changes nothing, as the picker's does.
 */
export const placeStep = ({
  item,
  projectKey,
  title,
  outLabel,
  places,
  onMove,
}: PlaceStepInput): PaletteStep => ({
  title,
  subject: itemKeyOf(projectKey, item.number),
  items: (): readonly PaletteItem[] => {
    // Headed by the item's name: the field already says the action and the chip the key, so the list says what is moving.
    const section = { id: 'step', label: item.title };
    const out: PaletteItem = {
      id: 'place:out',
      group: 'actions',
      section,
      label: outLabel,
      glyph: 'confirm',
      tile: <WorkGlyph name="minus" />,
      recency: '',
      ...(item.parentId === null ? { checked: true } : {}),
      after: 'return',
      run: (): void => {
        if (item.parentId !== null) onMove(null);
      },
    };
    return [
      out,
      ...places().map((place): PaletteItem => {
        const key = itemKeyOf(projectKey, place.item.number);
        return {
          id: `place:${place.item.id}`,
          group: 'actions',
          section,
          label: place.item.title,
          keywords: [key],
          hint: key,
          glyph: 'confirm',
          tile: <WorkGlyph name={place.stage ? 'layers' : 'sub'} />,
          recency: '',
          ...(place.item.id === item.parentId ? { checked: true } : {}),
          after: 'return',
          run: (): void => {
            if (place.item.id !== item.parentId) onMove(place.item);
          },
        };
      }),
    ];
  },
});

/** A subject's heading: Actions for KMY-7, or the bar's words for the items chosen (2 selected). */
export const headingOf = (t: Translate, names: readonly string[]): string => {
  const [only] = names;
  return names.length === 1 && only !== undefined
    ? t('palette.actionsFor', { name: only })
    : t('projects.list.selected', { count: names.length });
};
