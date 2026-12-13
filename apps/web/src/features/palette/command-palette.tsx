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
import * as RadixDialog from '@radix-ui/react-dialog';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { SEARCH_QUERY_MAX } from '@purlay/types';
import { Icon } from '../../components/icon';
import { Avatar } from '../../ui/avatar';
import { GroupFace } from '../../ui/group-face';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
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
import { GROUPS, rank, type PaletteGroup, type PaletteItem, type Shown } from './rank';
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

/** The sections a group is drawn in: one for most groups, one for each source in the find's and each module's places. */
const sectionsOf = (
  group: PaletteGroup,
  entries: readonly Shown[],
  heading: string,
): readonly {
  readonly id: string;
  readonly heading: string;
  readonly entries: readonly Shown[];
}[] => {
  if (group !== 'found' && group !== 'places') return [{ id: group, heading, entries }];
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

/**
 * The rows the modules the server runs offer from their own data (a project by its name), each loaded from the module's
 * chunk when the palette opens; nothing waits for them, and a module whose source fails to load offers its fixed places.
 */
const ModuleSources = ({
  onItems,
}: {
  readonly onItems: React.Dispatch<
    React.SetStateAction<Readonly<Record<string, readonly PaletteItem[]>>>
  >;
}): React.JSX.Element => {
  const modules = useModules();
  return (
    <>
      {running(modules).map((module) => {
        const Source = sourceOf(module);
        return Source === null ? null : (
          <RenderBoundary key={module.id} fallback={null}>
            <Suspense fallback={null}>
              <Source
                onItems={(items) => {
                  onItems((was) =>
                    was[module.id] === items ? was : { ...was, [module.id]: items },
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

const Body = ({ onClose }: { readonly onClose: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const core = usePaletteItems();
  const [sourced, setSourced] = useState<Readonly<Record<string, readonly PaletteItem[]>>>({});
  const items = useMemo(() => [...core, ...Object.values(sourced).flat()], [core, sourced]);
  const base = useId();
  const listId = `${base}-list`;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const { navigate } = useRoute();
  const { workspace } = useWorkspace();
  const operators = useSearchOperators();
  const found = useFind(query);
  const findFailure = found.failure === null ? null : describe(found.failure);
  // Searching the messages is chat's: a server without it offers no such last row.
  const chat = useRuns('chat');
  // Whatever was typed can always be searched for in the messages: the last row, never the only
  // way to find a channel, but the way to find what somebody said (`PRD.md` §4.6) — its operators
  // read as the search field reads them (D-224).
  const matched = useMemo(() => rank(items, query), [items, query]);
  const offered = useMemo(() => new Set(matched.map((entry) => entry.item.id)), [matched]);
  const shown = useMemo((): readonly Shown[] => {
    const words = query.trim();
    const withFound = [
      ...matched,
      ...foundItems(found.groups, { t, slug: workspace.slug, navigate, words: query.trim() })
        // A project a module already offers by its name is not offered a second time by the find.
        .filter((item) => !offered.has(item.id.replace(/^find:projects:/, 'project:')))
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
  }, [matched, offered, query, t, navigate, workspace, operators, chat, found.groups]);
  const current = shown[selected];
  const optionId = (index: number): string => `${base}-option-${String(index)}`;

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

  const move = (to: number): void => {
    if (shown.length === 0) return;
    setSelected(((to % shown.length) + shown.length) % shown.length);
  };

  const activate = async (entry: Shown | undefined): Promise<void> => {
    if (entry === undefined || busy) return;
    setFailed(null);
    try {
      const result = entry.item.run();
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
        move(selected + 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(selected - 1);
        return;
      case 'Home':
        event.preventDefault();
        move(0);
        return;
      case 'End':
        event.preventDefault();
        move(shown.length - 1);
        return;
      case 'Enter':
        event.preventDefault();
        void activate(current);
        return;
    }
  };

  const typed = query.trim() !== '';
  const listed = shown.filter((entry) => entry.item.group !== 'search').length;
  const announcement = !typed
    ? ''
    : listed === 0
      ? t('palette.empty', { query: query.trim() })
      : t('palette.results', { count: listed });

  let index = -1;
  return (
    <>
      <ModuleSources onItems={setSourced} />
      {/* The field's edge is the rows' edge below it, and its glyph sits in the rows' glyph column. */}
      <div className="p-2">
        <div className="flex h-control max-narrow:h-touch items-center gap-3 rounded-row border-hairline border-border-subtle bg-surface-050 px-3 text-ink-subtle focus-within:outline-focus focus-within:outline-focus-ring focus-within:outline-offset-focus">
          <span
            aria-hidden="true"
            className="inline-flex size-avatar-sm shrink-0 items-center justify-center"
          >
            <Icon name="search" />
          </span>
          <input
            type="text"
            role="combobox"
            aria-label={t('palette.title')}
            aria-expanded={shown.length > 0}
            aria-controls={shown.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={current === undefined ? undefined : optionId(selected)}
            autoComplete="off"
            spellCheck={false}
            placeholder={t(chat ? 'palette.placeholder' : 'palette.placeholder.noChat')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
              setFailed(null);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 truncate bg-transparent text-body text-ink outline-none placeholder:text-ink-muted"
          />
        </div>
      </div>

      {typed && listed === 0 && (
        // A long query is shortened in the words (`quoted`); the clamp only guards a narrow screen. Margins,
        // not padding, so a clamped third line is not drawn into them.
        <p className="mx-5 my-2 line-clamp-2 text-body text-ink-muted wrap-anywhere">
          {t('palette.empty', { query: quoted(query.trim()) })}
        </p>
      )}
      {shown.length === 0 ? null : (
        <div
          id={listId}
          role="listbox"
          aria-label={t('palette.listLabel')}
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
                  const active = mine === selected;
                  return (
                    <div
                      key={entry.item.id}
                      id={optionId(mine)}
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        void activate(entry);
                      }}
                      onPointerMove={(event) => {
                        const last = pointer.current;
                        pointer.current = { x: event.clientX, y: event.clientY };
                        if (last !== null && last.x === event.clientX && last.y === event.clientY)
                          return;
                        if (!active) setSelected(mine);
                      }}
                      // One height for every row, whatever its tile (glyph, avatar or faces): the list is a column.
                      className={cn(
                        'flex h-10 max-narrow:h-touch cursor-pointer items-center gap-3 rounded-row px-3 text-body text-ink',
                        active && 'bg-accent-subtle',
                      )}
                    >
                      {entry.item.faces !== undefined ? (
                        <GroupFace
                          peers={entry.item.faces}
                          surface={active ? 'selected' : 'surface'}
                        />
                      ) : entry.item.avatar === undefined ? (
                        <span
                          aria-hidden="true"
                          className="inline-flex size-avatar-sm shrink-0 items-center justify-center rounded-md bg-surface-200 text-ink-muted"
                        >
                          <Icon name={entry.item.glyph} />
                        </span>
                      ) : (
                        <Avatar
                          size="sm"
                          name={entry.item.avatar.name}
                          username={entry.item.avatar.username}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        <Emphasised text={entry.item.label} positions={entry.positions} />
                      </span>
                      {entry.item.hint === undefined ? null : (
                        <span className="max-w-1/3 shrink-0 truncate text-caption text-ink-muted">
                          {entry.item.hint}
                        </span>
                      )}
                    </div>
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
          {t('palette.hint.open')}
        </span>
        <span className="flex items-center gap-2">
          <Kbd>Esc</Kbd>
          {t('palette.hint.close')}
        </span>
      </div>
    </>
  );
};

export const CommandPalette = ({ open, onOpenChange }: CommandPaletteProps): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRuns('chat');
  const returnTo = useRef<HTMLElement | null>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-palette bg-scrim" />
        <RadixDialog.Content
          className="fixed inset-x-4 top-1/6 z-palette mx-auto flex max-w-palette animate-overlay-in flex-col overflow-hidden rounded-overlay border-hairline border-border-subtle bg-surface-100 text-ink shadow-float"
          onOpenAutoFocus={() => {
            // Before Radix moves focus in, the active element is still the opener.
            returnTo.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnTo.current?.focus();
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
            onClose={() => {
              onOpenChange(false);
            }}
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
