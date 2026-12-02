/**
 * An item, in the project's right panel (design §6.10; approved design, 2026-11-30): 540px over the work area, no dimming
 * behind it, sliding in from the window's edge; full width on a phone. Its head says where it is (stage › parent › its key),
 * Follow, Copy link, More and Close; then its title, its properties (status, assignee, due, start, estimate, priority,
 * stage), its description, its sub-items with how many are done, and its activity: its making and its comments.
 *
 * - **Every edit is shown at once** (`optimistic-change.ts`), and a refusal is said here with the reason.
 * - **Somebody else's change is said**: when an answer shows another person changed a field while this panel showed an older
 *   value, the field says "Changed by …" and a toast offers **Use mine**, which sends back the value that was shown.
 * - **Escape closes it**, focus going back to the item's row or card.
 *
 * A chunk of its own: the project screen asks for it the first time an item is opened.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_DEPTH_MAX,
  WORK_ITEM_PRIORITIES,
  itemKeyOf,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type User,
  type WorkItem,
  type WorkItemPriority,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { codeOf, failureKey } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { projectItemHref } from '../../router/project-addresses';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { useReducedMotion } from '../../ui/reduced-motion';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useWorkToast, useWorkCopier } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { conflictOf, type ConflictField } from './conflict';
import { estimateParts, readEstimate } from './estimate';
import { FollowButton } from './follow-button';
import { useCanDelete, useNewTitle } from './item-change';
import { FieldError } from './parts/work-field';
import { useOptimisticChanges, type ChangeOutcome } from './optimistic-change';
import { useProjectOverview } from './overview-query';
import { DOT_TEXT, PriorityMark, StatusGlyph, hueOfTone, pillLook } from './parts/pill';
import { Face } from './parts/face';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './parts/work-menu';
import { shortDay, daysFrom } from './health-words';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import {
  allowedParents,
  branchOf,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  refusalWords,
} from './project-work';
import { PlacePicker } from './parts/place-picker';
import {
  knownPeople,
  useCanEditProjects,
  useDescribeWorkFailure,
  useProjectsApi,
} from './projects-api';
import { PersonPicker } from './parts/person-picker';
import { bodyProblem, characters, titleProblem } from './work-item-text';
import type { ProjectWork } from './views/project-views';
import { WorkConfirmDialog } from './parts/work-dialog';

const ItemComments = lazy(() => import('./item-comments'));

/** How many times a save goes again against a write that did not touch what it saves, before it says it failed. */
const STALE_RETRIES = 3;

/** How long the toast saying somebody else's change stays: long enough to read it and reach Use mine. */
const CONFLICT_TOAST_MS = 7000;

/** The words for a field another person changed. */
const FIELD_WORDS: Readonly<Record<ConflictField, PlainKey>> = {
  title: 'projects.work.field.title',
  statusId: 'projects.work.field.status',
  assigneeId: 'projects.work.field.assignee',
  parentId: 'projects.work.field.place',
  startsOn: 'projects.work.field.start',
  dueOn: 'projects.work.field.due',
  estimateMinutes: 'projects.work.field.estimate',
  priority: 'projects.work.field.priority',
};

/** Where focus goes when the item's own row is not on screen to take it: the view's tab stop, a row or a card. */
const VIEW_TAB_STOP =
  '[data-screen="project"] [role="row"][tabindex="0"], [data-screen="project"] [data-board-column] [tabindex="0"]';

/** Focus fell to the page: nothing in it holds it. */
const focusFell = (): boolean => {
  const held = document.activeElement;
  return held === null || held === document.body || !held.isConnected;
};

/** Focus fell to the page, or is still in the panel that is closing: nothing that stays holds it. */
const focusLost = (): boolean =>
  focusFell() || document.activeElement?.closest('[data-item-panel]') !== null;

/** A sub-menu's card, as the design's menu draws it. */
const subContentClasses =
  'work-type work-surface z-popover max-h-palette-list min-w-menu overflow-y-auto rounded-xl bg-table-surface p-1 text-ink shadow-float-edge data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';
const subItemClasses =
  'flex h-control w-full cursor-pointer items-center gap-2-5 rounded-md px-2-5 text-left text-control font-normal text-ink data-[highlighted]:bg-table-hover data-[state=open]:bg-table-hover';

/** The ancestors of an item, top first. */
const ancestorsOf = (items: readonly SnapshotItem[], item: SnapshotItem): SnapshotItem[] => {
  const chain: SnapshotItem[] = [];
  let parentId = item.parentId;
  while (parentId !== null) {
    const parent = items.find((each) => each.id === parentId);
    if (parent === undefined) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
};

/** Minutes as the design writes them: 6h, 1h 30m, 45m. */
const timeWords = (t: ReturnType<typeof useI18n>['t'], total: number): string => {
  const { hours, minutes: rest } = estimateParts(total);
  if (hours === 0) return t('projects.panel.minutes', { minutes: rest });
  return rest === 0
    ? t('projects.panel.hours', { hours })
    : t('projects.panel.hoursMinutes', { hours, minutes: rest });
};

/** A property's row: its name with its glyph in the 112px column, its value beside it. */
const Prop = ({
  glyph,
  label,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex">
    <dt className="flex h-8 w-props-label shrink-0 items-center gap-2 text-control font-normal text-ink-secondary max-phone:w-props-label-narrow">
      <WorkGlyph name={glyph} size="sm" />
      {label}
    </dt>
    <dd className="m-0 flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2">{children}</dd>
  </div>
);

/** A property's value that opens its choices: the design's quiet button, its fill only under the pointer. */
// On a phone each takes a finger's 40, over the row's own height (polish v5.2).
const propButtonClasses =
  'max-phone:relative max-phone:after:absolute max-phone:after:-inset-1-5 -ml-2 inline-flex min-h-7 items-center gap-2 rounded-segment px-2 py-0-5 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover data-[state=open]:bg-table-hover';

/** The amber note beside a field another person changed. */
const ChangedChip = ({
  name,
  username,
}: {
  readonly name: string;
  readonly username: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-5-5 animate-fade-in items-center gap-1-5 rounded-pill bg-pill-amber-bg pr-2 pl-1 text-pill text-pill-amber-ink">
      <Face name={name} username={username} size="xs" />
      {t('projects.panel.changedBy', { name })}
    </span>
  );
};

/** The title, changed in place: Enter or leaving the field saves it, Escape puts it back. */
const TitleField = ({
  item,
  onChange,
}: {
  readonly item: SnapshotItem;
  readonly onChange: (title: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  useEffect(() => {
    setTitle(item.title);
  }, [item.title]);
  const problem = titleProblem(title);
  const save = (): void => {
    if (problem !== null || title.trim() === item.title) {
      if (problem !== null) setTitle(item.title);
      return;
    }
    onChange(title.trim());
  };
  return (
    <label className="block">
      <VisuallyHidden>{t('projects.items.editTitle')}</VisuallyHidden>
      <textarea
        rows={1}
        value={title}
        spellCheck={false}
        onChange={(event) => {
          setTitle(event.target.value.replace(/[\r\n]+/g, ' '));
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape' && title !== item.title) {
            event.stopPropagation();
            setTitle(item.title);
          }
        }}
        className="-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 py-0-5 text-panel-title text-ink outline-none transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus"
      />
    </label>
  );
};

/** The design's quiet value button that opens a field in its place, and gives focus back when the field closes. */
const usePropEditor = (): {
  readonly editing: boolean;
  readonly open: () => void;
  readonly close: () => void;
  readonly button: React.RefObject<HTMLButtonElement | null>;
} => {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (editing || !returning.current) return;
    returning.current = false;
    // The field took focus away with it: the value it was opened from takes it back, unless the person went elsewhere.
    if (focusFell()) button.current?.focus();
  }, [editing]);
  return {
    editing,
    open: (): void => {
      setEditing(true);
    },
    close: (): void => {
      returning.current = true;
      setEditing(false);
    },
    button,
  };
};

/** A day of the item, changed in place: a click opens the date field; Enter or leaving it saves, Escape puts it back. */
const DayField = ({
  label,
  day,
  readOnly,
  late,
  after,
  onChange,
}: {
  readonly label: string;
  readonly day: string | null;
  readonly readOnly: boolean;
  readonly late: boolean;
  readonly after: React.ReactNode;
  readonly onChange: (day: string | null) => void;
}): React.JSX.Element => {
  const { locale } = useI18n();
  const editor = usePropEditor();
  const words = day === null ? '—' : shortDay(locale, day);
  if (readOnly)
    return (
      <span
        className={cn('inline-flex items-center gap-2', late && 'font-medium text-pill-red-ink')}
      >
        <span className="tabular-nums">{words}</span>
        {after}
      </span>
    );
  if (editor.editing)
    return (
      <label className="-ml-2 inline-flex">
        <VisuallyHidden>{label}</VisuallyHidden>
        <input
          type="date"
          // The field is what a click on the date asked for: it takes focus when it appears.
          autoFocus
          defaultValue={day ?? ''}
          onBlur={(event) => {
            const next = event.currentTarget.value === '' ? null : event.currentTarget.value;
            editor.close();
            if (next !== day) onChange(next);
          }}
          onKeyDown={(event) => {
            // Its key goes no further: the value button that takes the focus back must not read it as a press.
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              event.currentTarget.value = day ?? '';
              event.currentTarget.blur();
            }
          }}
          className="h-small rounded-md border-hairline border-accent bg-table-surface px-2 text-control font-normal text-ink shadow-input-focus outline-none"
        />
      </label>
    );
  return (
    <button
      ref={editor.button}
      type="button"
      aria-label={`${label}: ${words}`}
      onClick={editor.open}
      className={cn(propButtonClasses, late && 'font-medium text-pill-red-ink')}
    >
      <span className="tabular-nums">{words}</span>
      {after}
    </button>
  );
};

/** The estimate, changed in place: typed as the design writes it ("6h", "1h 30m"), saved by Enter or leaving the field. */
const EstimateField = ({
  minutes,
  readOnly,
  after,
  onChange,
}: {
  readonly minutes: number | null;
  readonly readOnly: boolean;
  readonly after: React.ReactNode;
  readonly onChange: (minutes: number | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const editor = usePropEditor();
  const words = minutes === null ? '—' : timeWords(t, minutes);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // Set once the field is done with (saved or put back), so the blur its closing may fire saves nothing again.
  const settled = useRef(false);
  if (readOnly)
    return (
      <span className="inline-flex items-center gap-2">
        <span className="tabular-nums text-ink">{words}</span>
        {after}
      </span>
    );
  const save = (): boolean => {
    const read = readEstimate(typed);
    if (read === 'unreadable' || read === 'tooLong') {
      setProblem(
        t(
          read === 'tooLong'
            ? 'projects.panel.estimate.tooLong'
            : 'projects.panel.estimate.unreadable',
        ),
      );
      return false;
    }
    settled.current = true;
    editor.close();
    if (read !== minutes) onChange(read);
    return true;
  };
  if (editor.editing)
    return (
      <span className="-ml-2 inline-flex flex-col gap-1">
        <label className="inline-flex">
          <VisuallyHidden>{t('projects.panel.estimate')}</VisuallyHidden>
          <input
            // The field is what a click on the estimate asked for: it takes focus when it appears.
            autoFocus
            value={typed}
            autoComplete="off"
            spellCheck={false}
            placeholder={t('projects.panel.estimate.placeholder')}
            aria-invalid={problem === null ? undefined : true}
            aria-describedby={problem === null ? undefined : `${id}-problem`}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem(null);
            }}
            onBlur={() => {
              // What cannot be read stays in its field with the reason under it, never dropped unseen.
              if (!settled.current) save();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                save();
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                settled.current = true;
                setProblem(null);
                editor.close();
              }
            }}
            className="h-small w-28 rounded-md border-hairline border-accent bg-table-surface px-2 text-control font-normal text-ink tabular-nums shadow-input-focus outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {problem !== null && (
          <span id={`${id}-problem`} role="alert" className="text-meta text-pill-red-ink">
            {problem}
          </span>
        )}
      </span>
    );
  return (
    <button
      ref={editor.button}
      type="button"
      aria-label={`${t('projects.panel.estimate')}: ${words}`}
      onClick={() => {
        setTyped(minutes === null ? '' : timeWords(t, minutes));
        setProblem(null);
        settled.current = false;
        editor.open();
      }}
      className={propButtonClasses}
    >
      <span className="tabular-nums">{words}</span>
      {after}
    </button>
  );
};

/**
 * Descriptions a person wrote that could not be saved as they left them (too long, or refused by the network), by item: the
 * panel opens with the text again rather than the saved one, until it is saved (G0c UX-H1). Held for the page's life only.
 */
const unsavedDescriptions = new Map<
  string,
  {
    readonly text: string;
    /** The item's time of change, and its description, as the text was written against them. */
    readonly against: string;
    readonly base: string;
  }
>();

/**
 * The description, as text: saved by its button, not on every key, against the item as it was read, and saved as well when
 * the person leaves it, by moving the focus away, closing the panel or opening another item (G0c UX-H1): every other field
 * of the panel is saved as it is changed, and a description left unsaved was silently lost. Somebody else's write since
 * refuses the save (nothing is lost): their description is shown, the toast says who changed it, and Use mine saves the
 * person's text again.
 */
const Description = ({
  item,
  people,
  readOnly,
}: {
  readonly item: WorkItem;
  readonly people: readonly User[];
  readonly readOnly: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const id = useId();
  // A text kept from an earlier opening is saved against the item as it was then: a change of the description by somebody
  // else since is refused, shown and offered as Use mine, never written over unseen.
  const [kept] = useState(() => unsavedDescriptions.get(item.id));
  const against = kept?.against ?? item.updatedAt;
  const base = kept?.base ?? item.body;
  const [body, setBody] = useState(() => kept?.text ?? item.body);
  const [busy, setBusy] = useState(false);
  const tooLong = bodyProblem(body) === 'tooLong';
  // The last text a save was asked for: leaving does not send it again, nor a text the server already answered for (after a
  // conflict, theirs is shown and Use mine is the person's choice, never an automatic write over it).
  const asked = useRef<string | null>(null);
  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] });
  // A save on its way, read at once: a press of Save right after the blur that saved is not a second write.
  const saving = useRef(false);
  const save = async (text: string, against: string): Promise<void> => {
    if (saving.current) return;
    saving.current = true;
    asked.current = text;
    setBusy(true);
    try {
      let expected = against;
      // A write between that left the description alone (the person's own change of a field, or another's) is no
      // conflict for it: the save goes again against the item as it is, a few times at most.
      for (let attempt = 0; attempt < STALE_RETRIES; attempt += 1) {
        try {
          const answer = await api.updateWorkItem(workspace.id, item.id, {
            body: text,
            expectedUpdatedAt: expected,
          });
          unsavedDescriptions.delete(item.id);
          // The row's time follows, so the panel's next change is not taken for somebody else's.
          const answered = snapshotItemOf(answer);
          if (answered !== null && answer.projectId !== null)
            patchSnapshot(client, workspace.id, answer.projectId, answered);
          await reread();
          return;
        } catch (failure) {
          if (!isApiError(failure) || failure.code !== 'WORK_ITEM_CHANGED') {
            // Kept for the panel's next opening, which may be after it closed.
            unsavedDescriptions.set(item.id, { text, against: expected, base });
            show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
            return;
          }
          const current = await api.workItem(workspace.id, item.id).catch(() => null);
          if (current === null) {
            show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
            await reread();
            return;
          }
          if (current.body === base) {
            expected = current.updatedAt;
            continue;
          }
          // Somebody else changed the description itself: theirs is shown, and Use mine saves the person's text again. A text
          // kept from an earlier opening goes: Use mine holds it now, and theirs is what the next opening shows.
          unsavedDescriptions.delete(item.id);
          await reread();
          const by = people.find((person) => person.id === current.updatedBy);
          const name = by?.displayName ?? t('projects.comments.former');
          show({
            message: t('projects.panel.conflict', {
              name,
              fields: t('projects.work.field.description'),
            }),
            ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
            durationMs: CONFLICT_TOAST_MS,
            actionLabel: t('projects.panel.useMine'),
            onAction: (): void => {
              void save(text, current.updatedAt);
            },
          });
          return;
        }
      }
      show({ message: t('projects.items.updateFailed') });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  /** The text as the person left it: saved when it changed and may be, kept for the next opening when it may not. */
  const leave = (): void => {
    if (readOnly || body === item.body || body === asked.current) return;
    if (tooLong) {
      unsavedDescriptions.set(item.id, { text: body, against, base });
      return;
    }
    void save(body, against);
  };
  // Leaving by closing the panel or opening another item unmounts the field without a blur: the latest text is left then.
  const leaveLatest = useRef(leave);
  leaveLatest.current = leave;
  useEffect(
    () => (): void => {
      leaveLatest.current();
    },
    [],
  );
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="mb-2-5 flex items-center gap-2">
        <h3 id={id} className="m-0 text-row font-semibold text-ink">
          {t('projects.panel.description')}
        </h3>
      </div>
      {readOnly ? (
        <p
          aria-labelledby={id}
          className={cn(
            'm-0 text-prose break-words whitespace-pre-wrap',
            item.body === '' ? 'text-ink-tertiary' : 'text-ink-secondary',
          )}
        >
          {item.body === '' ? '—' : item.body}
        </p>
      ) : (
        <textarea
          aria-labelledby={id}
          value={body}
          placeholder={t('projects.panel.description.placeholder')}
          aria-invalid={tooLong ? true : undefined}
          aria-describedby={tooLong ? `${id}-hint` : undefined}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          onBlur={leave}
          className={cn(
            '-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 text-prose text-ink-secondary outline-none placeholder:text-ink-tertiary transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus',
            tooLong && 'shadow-title-focus',
          )}
        />
      )}
      {tooLong && (
        <p id={`${id}-hint`} role="alert" className="mt-1-5 text-meta text-pill-red-ink">
          {t('projects.items.body.tooLong', { max: WORK_ITEM_BODY_MAX, count: characters(body) })}
        </p>
      )}
      {!readOnly && body !== item.body && (
        <div className="mt-2 flex justify-end">
          <WorkButton
            tier="primary"
            height="small"
            disabled={tooLong || busy}
            aria-busy={busy || undefined}
            // A press keeps the focus in the text, so the press is the one save, not a blur's save and then the press's.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              void save(body, against);
            }}
          >
            {t('projects.panel.description.save')}
          </WorkButton>
        </div>
      )}
    </section>
  );
};

/** A status's hue and shape, as the project names them. */
const statusLook = (
  work: ProjectWork,
  statusId: string,
): {
  readonly name: string;
  readonly hue: ReturnType<typeof hueOfTone>;
  readonly shape: 'dashed' | 'half' | 'three_quarters' | 'check';
} => {
  const status = work.project.statuses.find((each) => each.id === statusId);
  return {
    name: status?.name ?? '',
    hue: hueOfTone(status?.tone ?? 'neutral'),
    shape: status?.glyph ?? 'dashed',
  };
};

/** Its sub-items: how many are done, a bar, each a row that opens in the panel; Add where a level is left. */
const SubItems = ({
  work,
  item,
  people,
  canEdit,
}: {
  readonly work: ProjectWork;
  readonly people: readonly User[];
  readonly item: SnapshotItem;
  readonly canEdit: boolean;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const id = useId();
  const [adding, setAdding] = useState(false);
  const title = useNewTitle(t);
  const reasonId = useId();
  const said = title.reason !== null;
  // How many of its sub-items are on their way: the line stays open to the next title meanwhile.
  const [saving, setSaving] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const children = work.items.filter((each) => each.parentId === item.id);
  const done = children.filter((child) => child.state === 'done').length;
  const canAdd =
    canEdit &&
    // Nothing sits under an item in no project (the server's rule): no sub-item is offered there.
    work.noProject === undefined &&
    item.depth < WORK_ITEM_DEPTH_MAX &&
    item.state === 'open' &&
    work.project.archivedAt === null;
  if (children.length === 0 && !canAdd) return null;
  const share = children.length === 0 ? 0 : Math.round((done / children.length) * 100);
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="mb-2-5 flex items-center gap-2">
        <h3 id={id} className="m-0 text-row font-semibold text-ink">
          {t('projects.panel.children')}
        </h3>
        {children.length > 0 && (
          <span className="text-fine-loose text-ink-tertiary tabular-nums">
            {t('projects.panel.subItemsDone', { done, count: children.length })}
          </span>
        )}
        {canAdd && (
          <WorkIconButton
            ref={addButton}
            glyph="plus"
            label={t('projects.panel.addChild')}
            className="ml-auto"
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>
      {children.length > 0 && (
        <>
          <div
            aria-hidden="true"
            className="mb-2 h-1 w-full overflow-hidden rounded-bar bg-progress-track"
          >
            <i
              className="block h-full rounded-bar bg-accent"
              style={{ width: `${String(share)}%` }}
            />
          </div>
          <ul className="m-0 border-t-hairline border-table-divider p-0">
            {children.map((child) => {
              const look = statusLook(work, child.statusId);
              const assignee = people.find((person) => person.id === child.assigneeId);
              const late =
                child.state !== 'done' && child.dueOn !== null && child.dueOn < work.today;
              return (
                <li key={child.id} className="list-none">
                  <button
                    type="button"
                    data-sub-item=""
                    onClick={() => {
                      work.open(child.id);
                    }}
                    className="flex min-h-10 w-full items-center gap-2-5 border-b-hairline border-table-divider px-1 text-left text-row font-normal transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus"
                  >
                    <span className={DOT_TEXT[look.hue]}>
                      <StatusGlyph shape={look.shape} size="sm" />
                    </span>
                    <VisuallyHidden>{`${look.name}: `}</VisuallyHidden>
                    <span className="min-w-12 shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                      {itemKeyOf(work.project.key, child.number)}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate max-phone:whitespace-normal',
                        child.state === 'done' ? 'text-ink-tertiary' : 'text-ink',
                      )}
                    >
                      {child.title}
                    </span>
                    {child.dueOn !== null && (
                      <span
                        className={cn(
                          'shrink-0 text-meta-loose whitespace-nowrap tabular-nums',
                          late ? 'font-medium text-pill-red-ink' : 'text-ink-secondary',
                        )}
                      >
                        {shortDay(locale, child.dueOn)}
                      </span>
                    )}
                    {assignee !== undefined && (
                      <Face
                        name={assignee.displayName}
                        username={assignee.username}
                        size="sm"
                        label={assignee.displayName}
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {adding && (
        <div className="mt-2">
          <form
            className={cn(
              'flex h-11 items-center gap-2 rounded-md bg-table-surface px-2',
              said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
            )}
            onSubmit={(event) => {
              event.preventDefault();
              const asked = title.take();
              if (asked === null) return;
              setSaving((was) => was + 1);
              api
                .createWorkItem(workspace.id, {
                  title: asked,
                  projectId: work.project.id,
                  parentId: item.id,
                })
                .then(async (made) => {
                  const row = snapshotItemOf(made);
                  if (row !== null) patchSnapshot(client, workspace.id, work.project.id, row);
                  await client.invalidateQueries({
                    queryKey: [...keys.workItems(workspace.id), 'overview'],
                  });
                })
                .catch((failure: unknown) => {
                  title.giveBack(asked);
                  show({
                    message: `${t('projects.items.new.failed')} ${refusalWords(t, describe, failure, work.project, work.items, item)}`,
                  });
                })
                .finally(() => {
                  setSaving((was) => was - 1);
                });
            }}
          >
            <WorkGlyph name="task" className="text-ink-tertiary" />
            <label className="min-w-0 flex-1">
              <VisuallyHidden>{t('projects.panel.addChild')}</VisuallyHidden>
              <input
                // The field is what Add sub-item asked for: it takes focus when it appears.
                autoFocus
                value={title.title}
                autoComplete="off"
                aria-busy={saving > 0}
                placeholder={t('projects.panel.addChild.placeholder')}
                {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
                onChange={(event) => {
                  title.change(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    setAdding(false);
                    title.clear();
                    // The line goes with its focus: Add sub-item, which opened it, takes it back.
                    addButton.current?.focus();
                  }
                }}
                className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
              />
            </label>
          </form>
          {title.reason === null ? null : <FieldError id={reasonId}>{title.reason}</FieldError>}
        </div>
      )}
    </section>
  );
};

/** A sub-menu of the More menu: a label, then its choices. */
const SubMenu = ({
  glyph,
  label,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Sub>
    <RadixMenu.SubTrigger className={subItemClasses}>
      <WorkGlyph name={glyph} className="text-ink-tertiary" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <WorkGlyph name="chevron-right" size="sm" className="text-ink-tertiary" />
    </RadixMenu.SubTrigger>
    <RadixMenu.Portal>
      <RadixMenu.SubContent className={subContentClasses} sideOffset={4} collisionPadding={8}>
        {children}
      </RadixMenu.SubContent>
    </RadixMenu.Portal>
  </RadixMenu.Sub>
);

/** What a change made in the panel shows on the item's row before its answer. */
type Shown = Partial<
  Pick<
    SnapshotItem,
    | 'title'
    | 'statusId'
    | 'state'
    | 'assigneeId'
    | 'dueOn'
    | 'startsOn'
    | 'estimateMinutes'
    | 'priority'
    | 'parentId'
  >
>;

interface Conflict {
  readonly itemId: string;
  readonly fields: readonly ConflictField[];
  readonly by: { readonly name: string; readonly username: string };
}

const ItemPanel = ({
  itemId,
  work,
  onClose,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const reduced = useReducedMotion();
  // A guest, or anyone in an archived project, sees the item without what would change it (the server refuses a guest).
  const canEdit = useCanEditProjects() && work.project.archivedAt === null;
  const canDelete = useCanDelete();
  const { user } = useSession();
  const copy = useWorkCopier();
  const { show } = useWorkToast();
  const heading = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [moved, setMoved] = useState<{ words: string; projectId: string; name: string } | null>(
    null,
  );
  const row = work.items.find((each) => each.id === itemId);
  const full = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const overview = useProjectOverview();
  const projectChanges = useOptimisticChanges(work.project.id, () => undefined);
  const changes = work.noProject?.changes ?? projectChanges;
  // Everyone the panel may name: the members, and the people the project's answer tells, whom a guest's members list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    setConflict(null);
    setRefusal(null);
  }, [itemId]);

  /**
   * Closes the panel, then makes sure focus is somewhere: the screen gives it to the item's row; when that row is not on
   * screen (its parent folded) or no longer exists, it goes to the first of `candidates` that is, then to the view's own tab
   * stop.
   */
  const closeTo = (candidates: readonly string[]): void => {
    onClose();
    // A view draws, scrolls to and focuses a row a frame after it is asked: each candidate is given that frame to take it.
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    void (async (): Promise<void> => {
      await frame();
      for (const candidate of candidates) {
        if (!focusLost()) return;
        work.focusItem.current?.(candidate);
        await frame();
      }
      if (focusLost()) document.querySelector<HTMLElement>(VIEW_TAB_STOP)?.focus();
    })();
  };
  /** Its ancestors, nearest first: where focus goes when its own row is folded away. */
  const upward = (): readonly string[] =>
    row === undefined
      ? []
      : ancestorsOf(work.items, row)
          .map((each) => each.id)
          .reverse();
  const finish = (): void => {
    closeTo(upward());
  };
  const close = (): void => {
    if (reduced) finish();
    else setLeaving(true);
  };
  const parents = useMemo(
    () =>
      row === undefined || work.noProject !== undefined
        ? []
        : allowedParents(work.project, work.items, row),
    [row, work.project, work.items, work.noProject],
  );
  const places = useMemo(
    () => placesInPlanOrder(work.project, work.items, parents),
    [work.project, work.items, parents],
  );
  // A project with stages calls the way out of them No stage; one without, the top of the project.
  const staged = work.project.types.some((type) => type.contains);
  const outLabel = staged
    ? noContainerWords(
        t,
        locale,
        work.project.types.find((type) => type.contains),
      )
    : t('projects.panel.parent.none');
  const [placing, setPlacing] = useState(false);
  const placeById = (id: string): SnapshotItem | undefined =>
    places.find((place) => place.item.id === id)?.item;

  /**
   * A change made here: shown at once and sent against the item as this panel showed it. A refusal is said in the panel. A
   * write somebody else made since is never overwritten unseen: the server refuses the change, the panel shows their values
   * with "Changed by …" on each field they changed and a toast naming those fields; where the person had changed the same
   * field, the toast offers Use mine, which sends the person's value again against the item as it now is. A change that
   * touched none of their fields is sent again at once.
   */
  const change = (
    item: SnapshotItem,
    shown: Shown,
    request: UpdateWorkItemRequest,
    accepted?: () => void,
  ): void => {
    setRefusal(null);
    void changes.change(item.id, shown, request, true).then((outcome: ChangeOutcome) => {
      if (outcome.kind === 'settled') accepted?.();
      if (outcome.kind === 'refused') {
        setRefusal(refusalWords(t, describe, outcome.failure, work.project, work.items, item));
      } else if (outcome.kind === 'conflict') {
        const { theirs, both } = conflictOf(outcome.shown, outcome.current, request);
        if (both.length === 0) change(outcome.current, shown, request, accepted);
        if (theirs.length > 0)
          said(outcome.current, theirs, both.length === 0 ? null : { shown, request });
      }
      // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
      void client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'overview'] });
    });
  };

  /** Another person's write, said: who, on each field they changed, and Use mine when the person's change was refused. */
  const said = (
    current: SnapshotItem,
    theirs: readonly ConflictField[],
    mine: { readonly shown: Shown; readonly request: UpdateWorkItemRequest } | null,
  ): void => {
    const by = people.find((person) => person.id === current.updatedBy);
    const name = by?.displayName ?? t('projects.comments.former');
    setConflict({
      itemId: current.id,
      fields: theirs,
      by: { name, username: by?.username ?? name },
    });
    show({
      message: t('projects.panel.conflict', {
        name,
        fields: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
          theirs.map((field) => t(FIELD_WORDS[field])),
        ),
      }),
      ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
      durationMs: CONFLICT_TOAST_MS,
      ...(mine === null
        ? {}
        : {
            actionLabel: t('projects.panel.useMine'),
            onAction: (): void => {
              setConflict(null);
              // Sent against the item as the snapshot now holds it, their write included.
              change(current, mine.shown, mine.request);
            },
          }),
    });
  };

  const changedBy = (field: ConflictField): React.JSX.Element | null =>
    conflict !== null && conflict.itemId === itemId && conflict.fields.includes(field) ? (
      <ChangedChip name={conflict.by.name} username={conflict.by.username} />
    ) : null;

  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';
  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  // The stage is the top of its branch when that is a stage; a stage itself has none above it, and a task in no stage none.
  const top = ancestors[0];
  const stage = top !== undefined && isContainer(work.project, top) ? top : undefined;
  const parent = ancestors.length > 1 ? ancestors.at(-1) : undefined;
  const key = row === undefined ? '' : itemKeyOf(work.project.key, row.number);

  let body: React.ReactNode;
  if (moved !== null) {
    body = (
      <div role="status" className="flex flex-col items-start gap-3">
        <p className="m-0 text-row text-ink">{moved.words}</p>
        <Link
          to="project"
          params={{ slug: workspace.slug, projectId: moved.projectId }}
          className="text-control text-accent-text hover:underline"
        >
          {t('projects.panel.openProject', { project: moved.name })}
        </Link>
      </div>
    );
  } else if (row === undefined) {
    body =
      gone || full.data !== undefined ? (
        <p role="status" className="m-0 text-row text-ink-tertiary">
          {t('projects.opened.gone')}
        </p>
      ) : (
        <LoadingStatus label={t('projects.opened.loading')} className="flex flex-col gap-3">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      );
  } else {
    const branch = branchOf(work.items, row.id).size - 1;
    const look = statusLook(work, row.statusId);
    const assignee = people.find((person) => person.id === row.assigneeId);
    const overdue =
      row.state !== 'done' && row.dueOn !== null && row.dueOn < work.today
        ? daysFrom(row.dueOn, work.today)
        : 0;
    const children = work.items.filter((each) => each.parentId === row.id);
    const childEstimates = children.flatMap((child) =>
      child.estimateMinutes === null ? [] : [child.estimateMinutes],
    );
    const statuses = work.project.statuses;
    const choose = (statusId: string): void => {
      const chosen = statuses.find((each) => each.id === statusId);
      if (chosen === undefined || chosen.id === row.statusId) return;
      change(row, { statusId, state: chosen.category }, { status: statusId });
    };
    const priority = row.priority;
    const assigneeWords =
      assignee === undefined ? (
        <span className="text-ink-tertiary">
          {row.assigneeId === null
            ? t('projects.items.nobody')
            : t('projects.items.assignedFormer')}
        </span>
      ) : (
        <>
          <Face name={assignee.displayName} username={assignee.username} size="sm" />
          {assignee.displayName}
        </>
      );
    body = (
      <>
        {canEdit ? (
          <TitleField
            item={row}
            onChange={(title) => {
              change(row, { title }, { title });
            }}
          />
        ) : (
          <p className="m-0 text-panel-title text-ink">{row.title}</p>
        )}
        {changedBy('title')}
        {refusal !== null && (
          <p
            role="alert"
            className="mt-2 flex items-start gap-2-5 rounded-lg bg-pill-red-bg px-3 py-2-5 text-note text-pill-red-ink"
          >
            <WorkGlyph name="lock" className="mt-hair" />
            <span className="min-w-0 flex-1">{refusal}</span>
          </p>
        )}
        <dl className="mt-4 mb-0 flex flex-col gap-0-5 text-control">
          <Prop glyph="task" label={t('projects.panel.status')}>
            {canEdit ? (
              <WorkMenu
                label={t('projects.panel.status')}
                open={statusOpen}
                onOpenChange={setStatusOpen}
                // On the menu itself, so a number key reaches it however it was opened: a click focuses the menu, not
                // a choice.
                onKeyDown={(event) => {
                  const at = Number(event.key) - 1;
                  const chosen = statuses[at];
                  if (Number.isInteger(at) && chosen !== undefined) {
                    event.preventDefault();
                    choose(chosen.id);
                    setStatusOpen(false);
                  }
                }}
                trigger={
                  <button
                    type="button"
                    aria-label={t('projects.work.statusOf', {
                      title: row.title,
                      status: look.name,
                    })}
                    className={cn(
                      pillLook(look.hue, 'md'),
                      'hover:shadow-pill-hover max-phone:relative max-phone:after:absolute max-phone:after:-inset-y-2-5',
                    )}
                  >
                    <StatusGlyph shape={look.shape} />
                    {look.name}
                  </button>
                }
              >
                <>
                  <WorkMenuLabel>{t('projects.panel.status')}</WorkMenuLabel>
                  {statuses.map((each, at) => {
                    const shape = statusLook(work, each.id);
                    return (
                      <WorkMenuChoice
                        key={each.id}
                        checked={each.id === row.statusId}
                        {...(at < 9 ? { shortcut: String(at + 1) } : {})}
                        mark={
                          <span className={DOT_TEXT[shape.hue]}>
                            <StatusGlyph shape={shape.shape} size="sm" />
                          </span>
                        }
                        onSelect={() => {
                          choose(each.id);
                        }}
                      >
                        {each.name}
                      </WorkMenuChoice>
                    );
                  })}
                </>
              </WorkMenu>
            ) : (
              <span className={pillLook(look.hue, 'md')}>
                <StatusGlyph shape={look.shape} />
                {look.name}
              </span>
            )}
            {changedBy('statusId')}
          </Prop>
          <Prop glyph="user" label={t('projects.panel.assignee')}>
            {canEdit ? (
              <PersonPicker
                label={t('projects.panel.assignee')}
                members={work.members}
                meId={user.id}
                leadId={work.project.leadId}
                value={row.assigneeId}
                people={people}
                onChange={(assigneeId) => {
                  if (assigneeId !== row.assigneeId) change(row, { assigneeId }, { assigneeId });
                }}
                trigger={
                  <button type="button" className={propButtonClasses}>
                    {assigneeWords}
                  </button>
                }
              />
            ) : (
              <span className="inline-flex items-center gap-2">{assigneeWords}</span>
            )}
            {changedBy('assigneeId')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.due')}>
            <DayField
              label={t('projects.panel.due')}
              day={row.dueOn}
              readOnly={!canEdit}
              late={overdue > 0}
              after={
                overdue > 0 ? (
                  <span className="font-normal text-ink-tertiary">
                    {t('projects.panel.overdueDays', { count: overdue })}
                  </span>
                ) : null
              }
              onChange={(dueOn) => {
                if (dueOn !== null && row.startsOn !== null && dueOn < row.startsOn) {
                  setRefusal(t('projects.panel.startAfterDue'));
                  return;
                }
                change(row, { dueOn }, { dueOn });
              }}
            />
            {changedBy('dueOn')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.start')}>
            <DayField
              label={t('projects.panel.start')}
              day={row.startsOn}
              readOnly={!canEdit}
              late={false}
              after={null}
              onChange={(startsOn) => {
                if (startsOn !== null && row.dueOn !== null && startsOn > row.dueOn) {
                  setRefusal(t('projects.panel.startAfterDue'));
                  return;
                }
                change(row, { startsOn }, { startsOn });
              }}
            />
            {changedBy('startsOn')}
          </Prop>
          <Prop glyph="clock" label={t('projects.panel.estimate')}>
            <EstimateField
              minutes={row.estimateMinutes}
              readOnly={!canEdit}
              after={
                childEstimates.length > 0 ? (
                  <span className="text-ink-tertiary">
                    {t('projects.panel.subItemsAdd', {
                      time: timeWords(
                        t,
                        childEstimates.reduce((sum, each) => sum + each, 0),
                      ),
                    })}
                  </span>
                ) : null
              }
              onChange={(estimateMinutes) => {
                change(row, { estimateMinutes }, { estimateMinutes });
              }}
            />
            {changedBy('estimateMinutes')}
          </Prop>
          <Prop glyph="signal" label={t('projects.panel.priority')}>
            {canEdit ? (
              <WorkMenu
                label={t('projects.panel.priority')}
                trigger={
                  <button type="button" className={propButtonClasses}>
                    <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
                    {priority === 'none' && (
                      <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>
                    )}
                  </button>
                }
              >
                {[...WORK_ITEM_PRIORITIES].reverse().map((each: WorkItemPriority) => (
                  <WorkMenuChoice
                    key={each}
                    checked={priority === each}
                    onSelect={() => {
                      if (each !== priority) change(row, { priority: each }, { priority: each });
                    }}
                  >
                    {t(`projects.priority.${each}`)}
                  </WorkMenuChoice>
                ))}
              </WorkMenu>
            ) : (
              <span className="inline-flex items-center">
                <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
                {priority === 'none' && (
                  <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>
                )}
              </span>
            )}
            {changedBy('priority')}
          </Prop>
          <Prop glyph="flag" label={t('projects.panel.stage')}>
            {canEdit && staged && !isContainer(work.project, row) && ancestors.length <= 1 ? (
              <PlacePicker
                label={t('projects.panel.stage')}
                projectKey={work.project.key}
                places={places.filter((place) => place.stage)}
                outLabel={outLabel}
                value={stage?.id ?? null}
                onChange={(parentId) => {
                  if (parentId === row.parentId) return;
                  moveUnder(row, parentId === null ? null : (placeById(parentId) ?? null));
                }}
                trigger={
                  <button
                    type="button"
                    aria-label={`${t('projects.panel.stage')}: ${stage?.title ?? t('projects.place.noneShort')}`}
                    className={propButtonClasses}
                  >
                    {stage === undefined ? (
                      <span className="text-ink-tertiary">—</span>
                    ) : (
                      <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
                        {stage.title}
                      </span>
                    )}
                  </button>
                }
              />
            ) : stage === undefined ? (
              <span className="text-ink-tertiary">—</span>
            ) : (
              <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
                {stage.title}
              </span>
            )}
          </Prop>
        </dl>
        {full.data !== undefined ? (
          <Description
            key={full.data.updatedAt}
            item={full.data}
            people={people}
            readOnly={!canEdit}
          />
        ) : full.isError && !gone ? (
          <p className="mt-8 text-meta text-pill-red-ink">{describe(full.error)}</p>
        ) : (
          <div className="mt-8">
            <Skeleton />
          </div>
        )}
        <SubItems work={work} item={row} people={people} canEdit={canEdit} />
        <section aria-labelledby={`activity-${row.id}`} className="mt-8">
          <div className="mb-2-5 flex items-center gap-2">
            <h3 id={`activity-${row.id}`} className="m-0 text-row font-semibold text-ink">
              {t('projects.panel.activity')}
            </h3>
          </div>
          <Suspense fallback={<Skeleton />}>
            <ItemComments
              itemId={row.id}
              archived={work.project.archivedAt !== null}
              members={work.members}
              people={people}
              created={
                full.data === undefined
                  ? null
                  : { by: full.data.createdBy, at: full.data.createdAt }
              }
            />
          </Suspense>
        </section>
        <WorkConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('projects.items.deleteTitle')}
          description={
            branch === 0
              ? t('projects.items.deleteBody', { title: row.title })
              : t('projects.panel.deleteBranch', { title: row.title, count: branch })
          }
          confirmLabel={t('projects.items.delete')}
          confirmGlyph="trash"
          onConfirm={() => {
            const ids = [...branchOf(work.items, row.id)];
            // Focus goes to the row that takes its place: the next of its siblings, else the one before, else its parent.
            // In the order they were made, as the List draws them by default.
            const siblings = work.items
              .filter((each) => each.parentId === row.parentId)
              .toSorted((a, b) => a.number - b.number);
            const at = siblings.findIndex((each) => each.id === row.id);
            const after = [siblings[at + 1], siblings[at - 1]].flatMap((each) =>
              each === undefined ? [] : [each.id],
            );
            void api
              .deleteWorkItem(workspace.id, row.id)
              .then(async () => {
                for (const id of ids) removeFromSnapshot(client, workspace.id, work.project.id, id);
                closeTo([...after, ...upward()]);
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({ message: `${t('projects.items.deleteFailed')} ${describe(failure)}` });
              });
          }}
        />
      </>
    );
  }

  const others = (overview.data?.rows ?? []).filter((each) => each.projectId !== work.project.id);
  const holds = row !== undefined && work.items.some((each) => each.parentId === row.id);
  const moveTo = (to: { readonly projectId: string; readonly name: string }): void => {
    if (row === undefined) return;
    void (async (): Promise<void> => {
      try {
        const done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
        removeFromSnapshot(client, workspace.id, work.project.id, row.id);
        const there = await api.project(workspace.id, to.projectId);
        setMoved({
          words: t('projects.panel.moved', {
            project: to.name,
            type: there.types.find((type) => type.id === done.typeId)?.name ?? '',
            status: there.statuses.find((status) => status.id === done.statusId)?.name ?? '',
          }),
          projectId: to.projectId,
          name: to.name,
        });
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      } catch (failure) {
        show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
      }
    })();
  };
  /** A move under another item (or to the top, `null`), said with Undo, which puts it back where it was. */
  const moveUnder = (item: SnapshotItem, parent: SnapshotItem | null): void => {
    const key = itemKeyOf(work.project.key, item.number);
    const was = item.parentId;
    // Said moved, with its Undo, once the server has taken it: a refused move is said only as the refusal (G0 M3).
    change(item, { parentId: parent?.id ?? null }, { parentId: parent?.id ?? null }, () => {
      // The List opens down to where it went, so it does not vanish into a folded stage (G0c CO-P7).
      work.revealItem?.current?.(item.id);
      show({
        glyph: 'check',
        // A stage is named by its words, never by its key (UX-M4).
        message:
          parent === null
            ? staged
              ? t('projects.work.movedOut', { key, place: outLabel })
              : t('projects.work.movedTop', { key })
            : isContainer(work.project, parent)
              ? t('projects.work.movedToStage', { key, stage: parent.title })
              : t('projects.work.movedUnder', {
                  key,
                  parent: `${itemKeyOf(work.project.key, parent.number)} ${parent.title}`,
                }),
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          change({ ...item, parentId: parent?.id ?? null }, { parentId: was }, { parentId: was });
        },
      });
    });
  };
  const link = (): void => {
    copy(
      new URL(projectItemHref(workspace.slug, work.project.id, itemId), window.location.origin)
        .href,
      t('projects.panel.linkCopied'),
    );
  };

  return (
    <aside
      aria-labelledby={`panel-${itemId}`}
      data-item-panel=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        event.preventDefault();
        close();
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) finish();
      }}
      className={cn(
        'work-type absolute inset-y-0 right-0 z-overlay flex w-item-panel max-w-full flex-col border-table-border bg-table-surface text-ink shadow-work-panel work-surface max-phone:w-full phone:border-l-hairline',
        !reduced && (leaving ? 'animate-work-panel-out' : 'animate-work-panel-in'),
      )}
    >
      <div className="flex h-13 shrink-0 items-center gap-1 border-b-hairline border-table-divider pr-3 pl-6">
        <div
          ref={heading}
          id={`panel-${itemId}`}
          tabIndex={-1}
          className="flex min-w-0 items-center gap-1-5 text-control font-normal text-ink-tertiary outline-none"
        >
          <VisuallyHidden>{row?.title ?? t('projects.panel.label')}</VisuallyHidden>
          {stage !== undefined && (
            <>
              <WorkGlyph name="flag" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  work.open(stage.id);
                }}
                className="-my-1 min-w-0 truncate py-1 hover:text-ink max-phone:hidden"
              >
                {stage.title}
              </button>
            </>
          )}
          {parent !== undefined && (
            <>
              <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  work.open(parent.id);
                }}
                className="relative shrink-0 tabular-nums after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:text-ink max-phone:hidden"
              >
                {itemKeyOf(work.project.key, parent.number)}
              </button>
            </>
          )}
          {row !== undefined && (
            <>
              {stage !== undefined && (
                <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              )}
              <span aria-hidden="true" className="shrink-0 text-ink-secondary tabular-nums">
                {key}
              </span>
            </>
          )}
        </div>
        <span className="flex-1" />
        {/* Following is a read (a guest follows too), but nothing of an archived project is followed (D-371). */}
        {row !== undefined && work.project.archivedAt === null && <FollowButton itemId={row.id} />}
        <WorkIconButton glyph="link" label={t('projects.panel.copyLink')} onClick={link} />
        {row !== undefined && (
          <PlacePicker
            label={t('projects.panel.moveUnder')}
            projectKey={work.project.key}
            places={places}
            outLabel={outLabel}
            value={row.parentId}
            open={placing}
            onOpenChange={setPlacing}
            onChange={(parentId) => {
              if (parentId === row.parentId) return;
              moveUnder(row, parentId === null ? null : (placeById(parentId) ?? null));
            }}
            trigger={
              <WorkMenu
                align="end"
                label={t('projects.panel.more')}
                trigger={<WorkIconButton glyph="more" label={t('projects.panel.more')} />}
              >
                <WorkMenuItem glyph="link" onSelect={link}>
                  {t('projects.panel.copyLink')}
                </WorkMenuItem>
                {canEdit && <WorkMenuSeparator />}
                {canEdit && parents.length > 0 && (
                  <WorkMenuItem
                    glyph="sub"
                    onSelect={() => {
                      // Opened once the menu has gone, so the menu's return of focus does not take it from the field.
                      window.setTimeout(() => {
                        setPlacing(true);
                      }, 0);
                    }}
                  >
                    {t('projects.panel.moveUnder')}
                  </WorkMenuItem>
                )}
                {canEdit && !holds && others.length > 0 && (
                  <SubMenu glyph="arrow-right" label={t('projects.panel.moveToProjectMenu')}>
                    {others.map((each) => (
                      <RadixMenu.Item
                        key={each.projectId}
                        className={subItemClasses}
                        onSelect={() => {
                          moveTo(each);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{each.name}</span>
                      </RadixMenu.Item>
                    ))}
                  </SubMenu>
                )}
                {canEdit && full.data !== undefined && canDelete(full.data) && (
                  <>
                    <WorkMenuSeparator />
                    <WorkMenuItem
                      glyph="trash"
                      danger
                      onSelect={() => {
                        setAsking(true);
                      }}
                    >
                      {t('projects.items.delete')}
                    </WorkMenuItem>
                  </>
                )}
              </WorkMenu>
            }
          />
        )}
        <WorkIconButton
          glyph="close"
          label={t('projects.panel.close')}
          shortcut="Esc"
          onClick={close}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-8 max-phone:px-4 max-phone:pt-4">
        {body}
      </div>
    </aside>
  );
};

export default ItemPanel;
