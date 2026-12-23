/**
 * The command palette: the primary way to move around, and keyboard-first by construction
 * (`UX.md` §1, §7).
 *
 * **A Radix dialog around a hand-written listbox** (D-98 §7). Radix publishes no combobox,
 * and `cmdk` would be a dependency on top of Radix for the one part of the pattern
 * that is a screenful: an input that *owns* focus while an option is *current*. The
 * argument for primitives is that focus and ARIA fail silently when hand-written —
 * so this is the component the keyboard-path and `axe` tests are about. The dialog
 * gives focus trapping, Escape, a click outside and the return of focus; the listbox
 * follows the WAI-ARIA combobox pattern: the input is the `combobox`, the options are
 * never focused, and `aria-activedescendant` names the current one.
 *
 * **Typing never leaves the input.** The arrows move the current option, Home and End
 * jump to the ends, Enter does it, and nothing else is stolen; the mouse can move the
 * current option only by actually moving (a list that scrolls under a still pointer
 * must not change what Enter will do).
 *
 * **A row has a tile**: a person's avatar, or the glyph of what the row is on a quiet square, so
 * the eye can sort the list by shape before it reads a word.
 *
 * **Matches are shown with weight, not colour**: the letters that matched are
 * semibold, so the emphasis survives every theme and every kind of colour vision.
 */
import { useDescribeFailure } from '../../data/failure';
import { useToast } from '../../ui/toast';
import * as RadixDialog from '@radix-ui/react-dialog';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SEARCH_QUERY_MAX } from '@purlay/types';
import { Icon } from '../../components/icon';
import { Avatar } from '../../ui/avatar';
import { GroupFace } from '../../ui/group-face';
import { CELL_EDITOR } from '../../ui/grid-focus';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { openerOf } from '../../ui/dialog';
import { Kbd, keyHintsClasses } from '../../ui/kbd';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { searchHref } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useSearchOperators } from '../chat/search/use-operators';
import { useModules, useRuns } from '../session/session';
import { running, type ModuleManifestOf } from '../../modules/registry';
import type { PaletteSource } from '../../modules/manifest';
import { useWorkspace } from '../shell/workspace';
import { RenderBoundary } from '../shell/failure-boundary';
import { foundItems, useFind } from './find';
import {
  GROUPS,
  rank,
  type PaletteGroup,
  type PaletteItem,
  type PaletteStep,
  type Shown,
} from './rank';
import { usePaletteItems } from './use-palette-items';

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/** A label with the matched letters in semibold. */
const Emphasised = ({
  text,
  positions,
}: {
  readonly text: string;
  readonly positions: readonly number[];
}): React.JSX.Element => {
  if (positions.length === 0) return <>{text}</>;
  const marked = new Set(positions);
  const runs: { readonly text: string; readonly strong: boolean }[] = [];
  // By UTF-16 position, as the matcher reports them; a run is rejoined, so a pair is never torn.
  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index);
    const strong = marked.has(index);
    const last = runs.at(-1);
    if (last?.strong === strong) runs[runs.length - 1] = { text: last.text + character, strong };
    else runs.push({ text: character, strong });
  }
  return (
    <>
      {runs.map((run, index) =>
        run.strong ? (
          <b key={index} className="font-semibold text-ink">
            {run.text}
          </b>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </>
  );
};

const GROUP_LABEL = {
  // Each subject's actions are a section headed by the subject (`section`, D-420); this one is never drawn as one.
  actions: 'palette.title',
  views: 'palette.group.views',
  // Each module's places are a section headed by the module (`section`); this one is never drawn as one.
  places: 'palette.group.views',
  channels: 'palette.group.channels',
  people: 'palette.group.people',
  settings: 'palette.group.settings',
  // Each source the find answered is a section with its own heading (`find.ts`); this one is never drawn as one.
  found: 'palette.group.search',
  search: 'palette.group.search',
} as const satisfies Record<PaletteGroup, string>;

/**
 * The sections a group is drawn in: one for most groups, one for each source in the find's and each module's places, one for each
 * subject of the actions.
 */
const sectionsOf = (
  group: PaletteGroup,
  entries: readonly Shown[],
  heading: string,
): readonly {
  readonly id: string;
  readonly heading: string;
  readonly entries: readonly Shown[];
}[] => {
  if (group !== 'found' && group !== 'places' && group !== 'actions')
    return [{ id: group, heading, entries }];
  const sections: { id: string; heading: string; entries: Shown[] }[] = [];
  for (const entry of entries) {
    const section = entry.item.section ?? { id: 'found', label: heading };
    const known = sections.find((candidate) => candidate.id === section.id);
    if (known === undefined)
      sections.push({ id: section.id, heading: section.label, entries: [entry] });
    else known.entries.push(entry);
  }
  return sections;
};

/**
 * The most of a query the empty message quotes, in characters. Shortened in the words, not by the line's
 * clamp: Turkish puts the query before "eşleşme yok", so a clamp would cut off the words that say it.
 */
const QUOTED_QUERY_LENGTH = 32;

/**
 * Where the focus goes back when the palette closes: what had it; for a menu, which the palette may close, its button; or, for a
 * List cell's editor (which the palette's focus closes, its words saved), the cell it edited, which stays (D-448).
 */
const focusHomeOf = (active: Element | null): HTMLElement | null => {
  if (!(active instanceof HTMLElement)) return null;
  if (active.closest(`[${CELL_EDITOR}]`) === null) return openerOf(active) ?? active;
  const cell = document.querySelector('[data-editing]');
  return cell instanceof HTMLElement ? cell : active;
};

/** The query as the empty message quotes it: whole when short, else its start and an ellipsis. */
const quoted = (query: string): string => {
  const characters = Array.from(query);
  if (characters.length <= QUOTED_QUERY_LENGTH) return query;
  return `${characters
    .slice(0, QUOTED_QUERY_LENGTH - 1)
    .join('')
    .trimEnd()}…`;
};

// One component per module's source, made once: a new one on each draw would load and mount it again.
const sources = new Map<string, React.LazyExoticComponent<PaletteSource>>();
const sourceOf = (module: ModuleManifestOf): React.LazyExoticComponent<PaletteSource> | null => {
  const source = 'paletteSource' in module ? module.paletteSource : undefined;
  if (source === undefined) return null;
  const known = sources.get(module.id);
  if (known !== undefined) return known;
  const made = lazy(source.load);
  sources.set(module.id, made);
  return made;
};

/** The current option and the list it was chosen in (`listOf`). */
interface Selection {
  readonly id: string;
  readonly list: string;
}

/** Which list the palette shows: the first one or a second step's, with the words typed in it. */
const listOf = (onStep: boolean, query: string): string => `${onStep ? 'step' : 'first'}:${query}`;

/** A module's rows, with the words they were made for; `null` for a source that failed, which holds nothing for any words. */
interface Sourced {
  readonly items: readonly PaletteItem[];
  readonly query: string | null;
}

/** A module's source that failed to render: its rows leave the palette, so they cannot hold its pin (`sourcesBehind`). */
const DroppedSource = ({ onDrop }: { readonly onDrop: () => void }): null => {
  useEffect(onDrop, [onDrop]);
  return null;
};

/**
 * The rows the modules the server runs offer from their own data (a project by its name), each loaded from the module's
 * chunk when the palette opens; nothing waits for them, and a module whose source fails to load offers its fixed places.
 */
const ModuleSources = ({
  onItems,
  from,
  query,
}: {
  readonly onItems: React.Dispatch<React.SetStateAction<Readonly<Record<string, Sourced>>>>;
  readonly from: Element | null;
  readonly query: string;
}): React.JSX.Element => {
  const modules = useModules();
  return (
    <>
      {running(modules).map((module) => {
        const Source = sourceOf(module);
        return Source === null ? null : (
          <RenderBoundary
            key={module.id}
            fallback={
              <DroppedSource
                onDrop={() => {
                  onItems((was) =>
                    was[module.id]?.query === null
                      ? was
                      : { ...was, [module.id]: { items: [], query: null } },
                  );
                }}
              />
            }
          >
            <Suspense fallback={null}>
              <Source
                from={from}
                query={query}
                onItems={(items) => {
                  onItems((was) =>
                    was[module.id]?.items === items && was[module.id]?.query === query
                      ? was
                      : { ...was, [module.id]: { items, query } },
                  );
                }}
              />
            </Suspense>
          </RenderBoundary>
        );
      })}
    </>
  );
};

/** A row the arrows stop on: an off row stops only where it has a reason to say, as a menu's disabled item does. */
const reachable = (entry: Shown): boolean => entry.item.off?.reason !== null;

/** What runs once the palette has gone, and whether the focus goes back first (`PaletteItem['after']`). */
interface Then {
  readonly after: 'return' | 'close';
  readonly run: PaletteItem['run'];
}

/** The second list the palette is on, the query it left behind and the row that opened it, so going back finds both again. */
interface OnStep {
  readonly step: PaletteStep;
  readonly query: string;
  readonly from: string;
}

interface BodyProps {
  /** Closes the palette; `then` runs once it has gone (`PaletteItem['after']`). */
  readonly onClose: (then?: Then) => void;
  /** What had the focus when the palette opened: where the module sources look for the item in focus (D-420). */
  readonly from: Element | null;
  /** Escape asks this first: on a second list it goes back and says so, and the palette stays. */
  readonly stepBack: React.RefObject<(() => boolean) | null>;
}

const Body = ({ onClose, from, stepBack }: BodyProps): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const core = usePaletteItems();
  const [sourced, setSourced] = useState<Readonly<Record<string, Sourced>>>({});
  const modules = useModules();
  // The modules whose sources the palette waits on before it pins a row (`sourcesBehind`).
  const sourceIds = useMemo(
    () => running(modules).flatMap((module) => (sourceOf(module) === null ? [] : [module.id])),
    [modules],
  );
  const items = useMemo(
    () => [...core, ...Object.values(sourced).flatMap((source) => source.items)],
    [core, sourced],
  );
  const base = useId();
  const listId = `${base}-list`;
  const [query, setQuery] = useState('');
  // The current option by its id, not its place: a source that answers late adds rows above it, and Enter must still do what is
  // highlighted (#1795). Kept with the list it was chosen in, so one chosen for other words is no choice here: a pin whose effect
  // React runs after the next key's reset (a commit's effects flushed ahead of a typed key) cannot outlive the words it was for.
  // None until one is pinned: then the first row the arrows stop on.
  const [selection, setSelection] = useState<Selection | null>(null);
  const [onStep, setOnStep] = useState<OnStep | null>(null);
  const list = listOf(onStep !== null, query);
  const selectedId = selection?.list === list ? selection.id : null;
  const setSelectedId = (id: string | null): void => {
    setSelection(id === null ? null : { id, list });
  };
  // The words the modules are asked with: none in a second step, whose choices are its own.
  const sourceQuery = onStep === null ? query : '';
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const { navigate } = useRoute();
  const { workspace } = useWorkspace();
  const operators = useSearchOperators();
  // On a second list nothing is asked of the find: what is typed narrows the choices.
  const found = useFind(onStep === null ? query : '');
  const findFailure = found.failure === null ? null : describe(found.failure);
  // Searching the messages is chat's: a server without it offers no such last row.
  const chat = useRuns('chat');
  const stepItems = useMemo(() => onStep?.step.items() ?? null, [onStep]);
  // Whatever was typed can always be searched for in the messages: the last row, never the only
  // way to find a channel, but the way to find what somebody said (`PRD.md` §4.6) — its operators
  // read as the search field reads them (D-224).
  const matched = useMemo(() => rank(stepItems ?? items, query), [stepItems, items, query]);
  const offered = useMemo(() => new Set(matched.map((entry) => entry.item.id)), [matched]);
  const shown = useMemo((): readonly Shown[] => {
    if (stepItems !== null) return matched;
    const words = query.trim();
    const withFound = [
      ...matched,
      ...foundItems(found.groups, { t, slug: workspace.slug, navigate, words: query.trim() })
        // A project a module already offers by its name, or an item by its key, is not offered a second time by the find.
        .filter(
          (item) =>
            !offered.has(
              item.id.replace(/^find:projects:/, 'project:').replace(/^find:work_items:/, 'item:'),
            ),
        )
        .map((item) => ({
          item,
          positions: [],
        })),
    ];
    if (words === '' || !chat) return withFound;
    const searching: PaletteItem = {
      id: 'search:messages',
      group: 'search',
      label: t('palette.searchFor', { query: words }),
      glyph: 'search',
      recency: '',
      run: () => {
        const asking = operators.lift(words);
        navigate(
          searchHref(
            workspace.slug,
            asking.words,
            asking.channelId,
            asking.authorId,
            asking.filters,
          ),
        );
      },
    };
    return [...withFound, { item: searching, positions: [] }];
  }, [stepItems, matched, offered, query, t, navigate, workspace, operators, chat, found.groups]);
  const pinned =
    selectedId === null ? -1 : shown.findIndex((entry) => entry.item.id === selectedId);
  const selected = pinned === -1 ? Math.max(shown.findIndex(reachable), 0) : pinned;
  const current = shown[selected];
  // What Enter does to the current row, said in the foot: a second step's choice is chosen, an item's action is run, the rest open.
  const enterHint =
    onStep !== null
      ? 'palette.hint.choose'
      : current?.item.runs === true
        ? 'palette.hint.run'
        : 'palette.hint.open';
  const optionId = (index: number): string => `${base}-option-${String(index)}`;
  const typed = query.trim() !== '';

  // What a person typed and was shown stays highlighted while later answers arrive above it (#1795): the first row is pinned once
  // drawn. Not the messages' search row, which is first only until the find answers, and never on an untyped list, whose first
  // group is the item actions a module hands up a moment after the palette opens.
  // Nor while a module still shows the rows it made for the words before: they are handed up after the list is drawn, so its rows
  // for these words (an item found by its key) would come in above a row pinned a moment too soon. A module whose source has not
  // arrived yet (its chunk loads as the palette opens) holds it too, or the find's row of the same letters would keep Enter from
  // the item the key names; one that failed holds nothing. Until then the first row is current without being pinned.
  const firstShownId = current?.item.id;
  const firstShownGroup = current?.item.group;
  const sourcesBehind = sourceIds.some((id) => {
    const source = sourced[id];
    return source === undefined || (source.query !== null && source.query !== sourceQuery);
  });
  useEffect(() => {
    if (selectedId !== null || !typed || firstShownId === undefined || sourcesBehind) return;
    if (firstShownGroup === 'search') return;
    setSelection({ id: firstShownId, list });
  }, [selectedId, typed, firstShownId, firstShownGroup, sourcesBehind, list]);

  // The current option stays in view as the arrows move it — with its group's heading when it is the
  // group's first, so wrapping round to the top never leaves the list opening on a nameless row.
  useEffect(() => {
    const option = document.getElementById(`${base}-option-${String(selected)}`);
    if (option === null) return;
    const group = option.closest('[role="group"]');
    if (group?.querySelector('[role="option"]') === option) {
      group.firstElementChild?.scrollIntoView({ block: 'nearest' });
    }
    option.scrollIntoView({ block: 'nearest' });
  }, [base, selected, shown]);

  const back = (): boolean => {
    if (onStep === null) return false;
    setQuery(onStep.query);
    setSelection({ id: onStep.from, list: listOf(false, onStep.query) });
    setOnStep(null);
    setFailed(null);
    return true;
  };
  // Read by the dialog's Escape, which Radix hears before the field does.
  useEffect(() => {
    stepBack.current = back;
  });

  /** The next row the arrows stop on from `at`, `by` one way, round the ends. */
  const move = (at: number, by: 1 | -1): void => {
    const count = shown.length;
    for (let step = 0; step < count; step++) {
      const next = shown[(((at + by * step) % count) + count) % count];
      if (next !== undefined && reachable(next)) {
        setSelectedId(next.item.id);
        return;
      }
    }
  };

  const activate = async (entry: Shown | undefined): Promise<void> => {
    if (entry === undefined || busy) return;
    const { item } = entry;
    // An off row says why it is off (its reason is in its name); choosing it does nothing, as a menu's disabled item.
    if (item.off !== undefined) return;
    setFailed(null);
    if (item.step !== undefined) {
      setOnStep({ step: item.step, query, from: item.id });
      setQuery('');
      setSelectedId(null);
      return;
    }
    if (item.after !== undefined) {
      onClose({ after: item.after, run: item.run });
      return;
    }
    try {
      const result = item.run();
      if (result instanceof Promise) {
        setBusy(true);
        await result;
      }
      onClose();
    } catch (failure) {
      setFailed(describe(failure));
    } finally {
      // A command that succeeded closes the palette; one that did not must not leave it stuck busy.
      setBusy(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    // An IME confirming a character is not a command: Enter there must not activate.
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(selected + 1, 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(selected - 1, -1);
        return;
      case 'Home':
        event.preventDefault();
        move(0, 1);
        return;
      case 'End':
        event.preventDefault();
        move(shown.length - 1, -1);
        return;
      case 'Enter':
        event.preventDefault();
        void activate(current);
        return;
      case 'Backspace':
        // With nothing left to delete, Backspace steps back out of a second list, as Escape does.
        if (query === '' && back()) event.preventDefault();
        return;
    }
  };

  const listed = shown.filter((entry) => entry.item.group !== 'search').length;
  const announcement =
    onStep !== null && !typed
      ? t('palette.step', { title: onStep.step.title, count: listed })
      : !typed
        ? ''
        : listed === 0
          ? t(onStep === null ? 'palette.empty' : 'palette.stepEmpty', { query: query.trim() })
          : t('palette.results', { count: listed });

  let index = -1;
  return (
    <>
      <ModuleSources onItems={setSourced} from={from} query={sourceQuery} />
      {/* The field's edge is the rows' edge below it, and its glyph sits in the rows' glyph column. */}
      <div className="p-2">
        <div className="flex h-control max-narrow:h-touch items-center gap-3 rounded-row border-hairline border-border-subtle bg-surface-050 px-3 text-ink-subtle focus-within:outline-focus focus-within:outline-focus-ring focus-within:-outline-offset-focus">
          {onStep === null ? (
            <span
              aria-hidden="true"
              className="inline-flex size-avatar-sm shrink-0 items-center justify-center"
            >
              <Icon name="search" />
            </span>
          ) : (
            // Back where there is no Escape or Backspace to press (a phone): the glyph's column, a finger's size on a narrow screen.
            // Out of the Tab order: the keyboard has Escape and Backspace, and the field keeps the focus and its ring.
            <button
              type="button"
              tabIndex={-1}
              aria-label={t('palette.back')}
              onMouseDown={(event) => {
                // The field keeps the focus, as a click on an option leaves it.
                event.preventDefault();
              }}
              onClick={() => {
                back();
                field.current?.focus();
              }}
              className="-ml-1 inline-flex size-control shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface-200 hover:text-ink max-narrow:-ml-3 max-narrow:size-touch"
            >
              <Icon name="back" />
            </button>
          )}
          {onStep === null ? null : (
            <span className="max-w-1/3 shrink-0 truncate rounded-sm bg-surface-200 px-1-5 text-caption font-medium text-ink-muted">
              {onStep.step.subject}
            </span>
          )}
          <input
            ref={field}
            type="text"
            role="combobox"
            aria-label={onStep === null ? t('palette.title') : onStep.step.title}
            aria-expanded={shown.length > 0}
            aria-controls={shown.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={current === undefined ? undefined : optionId(selected)}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              onStep !== null
                ? onStep.step.title
                : t(chat ? 'palette.placeholder' : 'palette.placeholder.noChat')
            }
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId(null);
              setFailed(null);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 truncate bg-transparent text-body text-ink outline-none placeholder:text-ink-placeholder"
          />
        </div>
      </div>

      {typed && listed === 0 && (
        // A long query is shortened in the words (`quoted`); the clamp only guards a narrow screen. Margins,
        // not padding, so a clamped third line is not drawn into them.
        <p className="mx-5 my-2 line-clamp-2 text-body text-ink-muted wrap-anywhere">
          {t(onStep === null ? 'palette.empty' : 'palette.stepEmpty', {
            query: quoted(query.trim()),
          })}
        </p>
      )}
      {shown.length === 0 ? null : (
        <div
          id={listId}
          role="listbox"
          aria-label={onStep === null ? t('palette.listLabel') : onStep.step.title}
          // Clicking an option must not take focus from the input: the combobox keeps it.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          className="max-h-palette-list scroll-py-2 overflow-y-auto px-2 pb-2"
        >
          {GROUPS.flatMap((group) =>
            sectionsOf(
              group,
              shown.filter((entry) => entry.item.group === group),
              t(GROUP_LABEL[group]),
            ),
          ).map(({ id: section, heading, entries }) => {
            if (entries.length === 0) return null;
            const headingId = `${base}-group-${section}`;
            return (
              <div key={section} role="group" aria-labelledby={headingId}>
                <div
                  id={headingId}
                  role="presentation"
                  className="px-3 pb-1 pt-2 text-label text-ink-muted"
                >
                  {heading}
                </div>
                {entries.map((entry) => {
                  index += 1;
                  const mine = index;
                  return (
                    <Row
                      key={entry.item.id}
                      id={optionId(mine)}
                      entry={entry}
                      active={mine === selected}
                      onActivate={() => {
                        void activate(entry);
                      }}
                      onPointerMove={(event) => {
                        const last = pointer.current;
                        pointer.current = { x: event.clientX, y: event.clientY };
                        if (last !== null && last.x === event.clientX && last.y === event.clientY)
                          return;
                        if (mine !== selected && reachable(entry)) setSelectedId(entry.item.id);
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {found.tooLong && (
        <p className="px-5 pb-2 text-caption text-ink-muted">
          {t('palette.findTooLong', { max: SEARCH_QUERY_MAX })}
        </p>
      )}
      {found.partial && (
        <p className="px-5 pb-2 text-caption text-ink-muted">{t('palette.findPartial')}</p>
      )}
      {(failed ?? findFailure) !== null && (
        <p role="alert" className="px-5 pb-2 text-label text-danger-text">
          {`${t(failed === null ? 'palette.findError' : 'palette.error')} ${failed ?? findFailure ?? ''}`}
        </p>
      )}
      <VisuallyHidden role="status" aria-live="polite">
        {announcement}
      </VisuallyHidden>

      <div className={cn(keyHintsClasses, 'touch-only:hidden')}>
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          <span className="ml-1">{t('palette.hint.move')}</span>
        </span>
        <span className="flex items-center gap-2">
          <Kbd>Enter</Kbd>
          {t(enterHint)}
        </span>
        <span className="flex items-center gap-2">
          <Kbd>Esc</Kbd>
          {t(onStep === null ? 'palette.hint.close' : 'palette.hint.back')}
        </span>
      </div>
    </>
  );
};

/** One option: its tile, its words, and at its end its quiet second line, why it is off, its key or its check. */
const Row = ({
  id,
  entry,
  active,
  onActivate,
  onPointerMove,
}: {
  readonly id: string;
  readonly entry: Shown;
  readonly active: boolean;
  readonly onActivate: () => void;
  readonly onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
}): React.JSX.Element => {
  const { item } = entry;
  const off = item.off;
  const reason = off?.reason ?? null;
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={off === undefined ? undefined : true}
      // The choice in use (the stage the item is in) is said, not only drawn: its check is hidden from a screen reader.
      aria-checked={item.checked === true ? true : undefined}
      onClick={onActivate}
      onPointerMove={onPointerMove}
      // One height for every row, whatever its tile (glyph, avatar or faces): the list is a column.
      className={cn(
        'flex h-10 max-narrow:h-touch items-center gap-3 rounded-row px-3 text-body',
        // An off row reads as the menu's disabled entry: its pointer says no, its glyph is as faint as its words.
        off === undefined ? 'cursor-pointer' : 'cursor-not-allowed',
        off !== undefined
          ? 'text-ink-faint'
          : item.danger === true
            ? 'text-pill-red-ink'
            : 'text-ink',
        active && 'bg-accent-subtle',
      )}
    >
      {item.faces !== undefined ? (
        <GroupFace peers={item.faces} surface={active ? 'selected' : 'surface'} />
      ) : item.avatar === undefined ? (
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex size-avatar-sm shrink-0 items-center justify-center rounded-md bg-surface-200',
            off !== undefined
              ? 'text-ink-faint'
              : item.danger === true
                ? 'text-pill-red-ink'
                : 'text-ink-muted',
          )}
        >
          {item.tile ?? <Icon name={item.glyph} />}
        </span>
      ) : (
        <Avatar size="sm" name={item.avatar.name} username={item.avatar.username} />
      )}
      <span className="min-w-0 flex-1 truncate">
        <Emphasised text={item.label} positions={entry.positions} />
      </span>
      {reason !== null && off?.said === false ? (
        // Said once under the rows that share it, as a menu's note says it, but every one of them names it for a screen reader.
        <VisuallyHidden>{reason}</VisuallyHidden>
      ) : null}
      {reason !== null && off?.said === true ? (
        <span className="max-w-1/2 shrink-0 truncate text-caption text-ink-muted">{reason}</span>
      ) : item.hint === undefined ? null : (
        <span className="max-w-1/3 shrink-0 truncate text-caption text-ink-muted">{item.hint}</span>
      )}
      {item.shortcut === undefined || off !== undefined ? null : (
        <span aria-hidden="true" className="shrink-0">
          <Kbd>{item.shortcut}</Kbd>
        </span>
      )}
      {item.checked === true ? (
        <span aria-hidden="true" className="inline-flex shrink-0 text-accent-text">
          <Icon name="confirm" />
        </span>
      ) : null}
    </div>
  );
};

export const CommandPalette = ({ open, onOpenChange }: CommandPaletteProps): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRuns('chat');
  const returnTo = useRef<HTMLElement | null>(null);
  // What runs once the palette has gone (an item action), after its return of focus or in place of it.
  const then = useRef<Then | null>(null);
  const describe = useDescribeFailure();
  const toast = useToast();
  // The palette is gone by then, so an action that fails says so in a toast, in the words the palette would have used.
  const runAfterClose = async (run: Then['run']): Promise<void> => {
    try {
      await run();
    } catch (failure) {
      toast.show({ tone: 'error', message: `${t('palette.error')} ${describe(failure)}` });
    }
  };
  const stepBack = useRef<(() => boolean) | null>(null);
  // What had the focus when it opened, read before Radix moves the focus in (its auto focus is a passive effect, after this one):
  // the module sources find the item in focus from it (D-420).
  const [from, setFrom] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    setFrom(active instanceof HTMLElement && active !== document.body ? active : null);
  }, [open]);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-palette bg-scrim" />
        <RadixDialog.Content
          className="fixed inset-x-4 top-1/6 z-palette mx-auto flex max-w-palette animate-overlay-in flex-col overflow-hidden rounded-overlay border-hairline border-border-subtle bg-surface-100 text-ink shadow-float"
          onOpenAutoFocus={() => {
            // Before Radix moves focus in, the active element is still the opener.
            returnTo.current = focusHomeOf(document.activeElement);
          }}
          onEscapeKeyDown={(event) => {
            // On a second list Escape steps back to the first; on the first it closes.
            if (stepBack.current?.() === true) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const next = then.current;
            then.current = null;
            // The opener may be gone (a row taken away while the palette was open): the focus is then left to the page.
            if (next?.after !== 'close' && returnTo.current?.isConnected === true)
              returnTo.current.focus();
            if (next !== null) void runAfterClose(next.run);
          }}
        >
          <VisuallyHidden asChild>
            <RadixDialog.Title>{t('palette.title')}</RadixDialog.Title>
          </VisuallyHidden>
          <VisuallyHidden asChild>
            <RadixDialog.Description>
              {t(chat ? 'palette.description' : 'palette.description.noChat')}
            </RadixDialog.Description>
          </VisuallyHidden>
          <Body
            from={from}
            stepBack={stepBack}
            onClose={(next) => {
              then.current = next ?? null;
              onOpenChange(false);
            }}
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
