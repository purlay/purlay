/**
 * An item's Dependencies in the panel (plan G2.5, design §6.29, G2 design §3.2): Blocked by, Blocks and Related, each with its
 * count and its empty sentence; another project's item named with its project, an archived one with "(archived project)".
 *
 * - **Add link**: the kind first (a radio group), then the find: this project's items from the snapshot at once, other
 *   projects' by key or among the workspace's newest items, read as the person pauses and dropped on the next key. What
 *   cannot be picked stays in the list, aria-disabled, with its reason. A refusal (a loop, a link there is, a limit) is said in
 *   the popover with the field and the kind kept.
 * - **Remove**: at once, said with Undo. A blocking link is the say of whoever leads every project it joins, an owner or an
 *   admin (D-378): to anyone else its control is a lock that says who may, predicted from what the screen holds; a `403`
 *   anyway puts the link back and says the same.
 */
import * as Popover from '@radix-ui/react-popover';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  itemKeyOf,
  type LinkedItem,
  type ProjectPage,
  type SnapshotItem,
  type WorkItem,
  type WorkItemLinkEntry,
  type WorkItemLinks,
  searchFold,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { cn } from '../../ui/cn';
import { LoadingStatus } from '../../ui/skeleton';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { useDescribeFailure } from '../../data/failure';
import { useProjectOverview } from './overview-query';
import { projectSnapshotKey } from './project-store';
import { useProjectsApi } from './projects-api';
import { branchOf, mayUnlink, useUnlinkRights } from './project-work';
import { StatusGlyph } from '../../ui/status-glyph';
import { useActiveOption } from '../../ui/active-option';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { workMenuContentClasses } from './parts/work-menu';
import { duringChange } from './parts/last-changes';
import { useUndoable } from './parts/undoable';
import { useWorkToast } from './parts/work-toast';
import { SkeletonBar } from './parts/work-states';
import type { ProjectWork, WorkActions } from './views/project-views';
import { failureInPlace } from '../../data/held-read';

type Group = 'blockedBy' | 'blocks' | 'related';
const GROUPS: readonly Group[] = ['blockedBy', 'blocks', 'related'];

/** How a link is made from this item, by the group it lands in. */
const KIND_OF: Readonly<Record<Group, 'blocked_by' | 'blocks' | 'relates'>> = {
  blockedBy: 'blocked_by',
  blocks: 'blocks',
  related: 'relates',
};

/** How long the find waits for the person to pause before it asks the server. */
const FIND_PAUSE_MS = 250;
/** The newest items of the workspace the find looks among for other projects' items. */
const FIND_RECENT = 50;
/** The recently changed shown before anything is typed. */
const RECENT_SHOWN = 8;
/** How long a row just linked keeps its arriving fill. */
const ARRIVED_MS = 1_200;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

const itemLinksKey = (workspaceId: string, itemId: string) =>
  [...keys.workItems(workspaceId), 'links', itemId] as const;

/** What a link's far item is called on its line: its key and title. */
const nameOf = (item: Pick<LinkedItem, 'key' | 'title'>): string =>
  item.key === null ? item.title : `${item.key} ${item.title}`;

/** Who may remove a link, as the screen can tell: anyone who may edit, the leads alone (`locked`), or nobody here. */
type Say =
  | { readonly kind: 'yes' }
  | { readonly kind: 'none' }
  | { readonly kind: 'locked'; readonly words: string };

interface Leads {
  readonly leadOf: (projectId: string) => string | null | undefined;
  readonly nameOf: (userId: string) => string;
  readonly projectName: (projectId: string) => string;
}

/** The sentence that says who may remove a blocking link: across projects, in one, or with a project that has no lead. */
const whoWords = (t: Translate, work: ProjectWork, far: LinkedItem, leads: Leads): string => {
  const here = work.project;
  if (far.projectId === null)
    return `${t('projects.links.who.none')} ${t('projects.links.who.noProject')}`;
  if (far.projectId === here.id)
    return here.leadId === null
      ? `${t('projects.links.who.none')} ${t('projects.links.who.noLead', { project: here.name })}`
      : t('projects.links.who.same', { name: leads.nameOf(here.leadId) });
  const farLead = leads.leadOf(far.projectId);
  const farName = far.projectName ?? leads.projectName(far.projectId);
  if (here.leadId === null)
    return `${t('projects.links.who.none')} ${t('projects.links.who.noLead', { project: here.name })}`;
  if (farLead === null)
    return `${t('projects.links.who.none')} ${t('projects.links.who.noLead', { project: farName })}`;
  return t('projects.links.who.cross', { a: here.name, b: farName });
};

export const ItemLinks = ({
  work,
  item,
  canEdit,
  actions,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly canEdit: boolean;
  readonly actions: Pick<WorkActions, 'openLinked'>;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const headingId = useId();
  const overview = useProjectOverview().data;
  const links = useQuery({
    queryKey: itemLinksKey(workspace.id, item.id),
    queryFn: ({ signal }) => api.itemLinks(workspace.id, item.id, signal),
  });
  // Links taken away here and not yet read again: gone from the list at once.
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const [arrived, setArrived] = useState<string | null>(null);
  useEffect(() => {
    if (arrived === null) return undefined;
    const timer = setTimeout(() => {
      setArrived(null);
    }, ARRIVED_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [arrived]);

  const leads: Leads = useMemo(
    () => ({
      leadOf: (projectId) => overview?.rows.find((row) => row.projectId === projectId)?.leadId,
      nameOf: (userId) =>
        work.members.find((member) => member.user.id === userId)?.user.displayName ??
        overview?.people?.find((person) => person.id === userId)?.displayName ??
        '',
      projectName: (projectId) =>
        overview?.rows.find((row) => row.projectId === projectId)?.name ?? '',
    }),
    [overview, work.members],
  );
  const unlink = useUnlinkRights();
  const sayOf = (group: Group, entry: WorkItemLinkEntry): Say => {
    if (!canEdit || entry.item.archived) return { kind: 'none' };
    if (group === 'related' || mayUnlink(unlink, work.project, entry.item.projectId))
      return { kind: 'yes' };
    return { kind: 'locked', words: whoWords(t, work, entry.item, leads) };
  };

  const reread = async (): Promise<void> => {
    await Promise.all([
      client.invalidateQueries({ queryKey: itemLinksKey(workspace.id, item.id) }),
      client.invalidateQueries({ queryKey: projectSnapshotKey(workspace.id, work.project.id) }),
      // A link moves health (plan G5): an item waiting on a late one of another project, and what it waits on, at both depths.
      client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'overview'] }),
    ]);
  };

  /** The link goes from the list at once: focus moves to the next row, else the one before, else Add link, never to the page. */
  const keepFocus = (control: HTMLElement): void => {
    const row = control.closest('li');
    const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
    const next =
      neighbour?.querySelector<HTMLElement>('button') ??
      control.closest('section')?.querySelector<HTMLElement>('[data-add-link]');
    next?.focus();
  };

  const remove = (group: Group, entry: WorkItemLinkEntry, words: string): void => {
    setRemoving((was) => new Set(was).add(entry.linkId));
    const back = (): void => {
      setRemoving((was) => {
        const next = new Set(was);
        next.delete(entry.linkId);
        return next;
      });
    };
    void duringChange(async (change) => {
      try {
        await api.removeLink(workspace.id, entry.linkId);
      } catch (failure) {
        change.end();
        back();
        show(
          isApiError(failure) && failure.status === 403
            ? {
                tone: 'error',
                message: t('projects.links.stays'),
                detail: words === '' ? describe(failure) : words,
              }
            : { tone: 'error', message: describe(failure) },
        );
        return;
      }
      await reread();
      back();
      change.end(() => {
        undoable.show({ message: t('projects.links.removed'), glyph: 'link' }, async () => {
          try {
            await api.createLink(workspace.id, item.id, {
              kind: KIND_OF[group],
              otherId: entry.item.id,
            });
          } catch (failure) {
            show({ tone: 'error', message: describe(failure) });
            return 'said';
          }
          await reread();
          return 'undone';
        });
      });
    });
  };

  const data = links.data;
  const count =
    data === undefined ? 0 : data.blockedBy.length + data.blocks.length + data.related.length;
  return (
    <section aria-labelledby={headingId} className="mt-8">
      {/* Add link comes with the links: its height is the row's from the start, so the groups under it do not move (D-369). */}
      <div
        className={cn(
          'mb-3 flex items-center gap-2',
          canEdit && 'min-h-small max-phone:min-h-touch',
        )}
      >
        <h3 id={headingId} className="m-0 text-row font-semibold text-ink">
          {t('projects.links.title')}
        </h3>
        {count > 0 ? (
          <span className="text-fine-loose text-ink-tertiary tabular-nums">
            {format.number(count)}
          </span>
        ) : null}
        {canEdit && data !== undefined ? (
          <AddLink
            work={work}
            item={item}
            links={data}
            onLinked={async (linkId) => {
              await reread();
              setArrived(linkId);
            }}
          />
        ) : null}
      </div>
      {failureInPlace(links) ? (
        <p className="m-0 flex items-center gap-2 text-meta text-pill-red-ink">
          {describe(links.error)}
          <WorkButton
            tier="ghost"
            height="small"
            press="grown"
            onClick={() => {
              void links.refetch();
            }}
          >
            {t('projects.action.retry')}
          </WorkButton>
        </p>
      ) : data === undefined ? (
        // The groups as an item with no link draws them, the most an item has: each named, a bar on its one line's room. Said
        // as loading once; the names are the shape's, read when the groups land.
        <LoadingStatus label={t('projects.links.loading')} className="flex flex-col gap-4">
          {GROUPS.map((group) => (
            <div key={group} aria-hidden="true">
              <h4 className="m-0 mb-1 flex items-center gap-1 text-fine-loose font-medium text-ink-secondary">
                {t(`projects.links.${group}`)}
              </h4>
              <p className="m-0 flex items-center text-meta">
                <SkeletonBar className="w-1/3" />
                {'\u00a0'}
              </p>
            </div>
          ))}
        </LoadingStatus>
      ) : (
        <div className="flex flex-col gap-4">
          {GROUPS.map((group) => {
            const entries = data[group].filter((entry) => !removing.has(entry.linkId));
            return (
              <div key={group}>
                <h4 className="m-0 mb-1 flex items-center gap-1 text-fine-loose font-medium text-ink-secondary">
                  {t(`projects.links.${group}`)}
                  <span className="text-ink-tertiary tabular-nums">
                    {format.number(entries.length)}
                  </span>
                </h4>
                {entries.length === 0 ? (
                  <p className="m-0 text-meta text-ink-tertiary">
                    {t(`projects.links.none.${group}`)}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col p-0">
                    {entries.map((entry) => (
                      <LinkRow
                        key={entry.linkId}
                        projectId={work.project.id}
                        group={group}
                        entry={entry}
                        say={sayOf(group, entry)}
                        arrived={arrived === entry.linkId}
                        onOpen={() => {
                          actions.openLinked(entry.item.id, entry.item.projectId);
                        }}
                        onRemove={(words, control) => {
                          keepFocus(control);
                          remove(group, entry, words);
                        }}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

const LinkRow = ({
  projectId,
  group,
  entry,
  say,
  arrived,
  onOpen,
  onRemove,
}: {
  /** The panel's project: another project's item is named with its project, one of this project's is not. */
  readonly projectId: string;
  readonly group: Group;
  readonly entry: WorkItemLinkEntry;
  readonly say: Say;
  readonly arrived: boolean;
  readonly onOpen: () => void;
  readonly onRemove: (words: string, control: HTMLElement) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const far = entry.item;
  const done = far.state === 'done';
  const label = far.key ?? far.title;
  return (
    <li
      className={cn(
        'group/link flex min-h-control items-center gap-2 rounded-md px-1 max-phone:min-h-touch',
        arrived && 'animate-arrive',
      )}
    >
      <StatusGlyph shape={done ? 'check' : 'dashed'} />
      <button
        type="button"
        onClick={onOpen}
        // 28 drawn in its 32 row (a phone's 44): pressed over the row's whole height, which its neighbours do not share.
        className="relative flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left text-control text-ink after:absolute after:inset-x-0 after:-inset-y-0-5 focus-visible:-outline-offset-focus max-phone:after:top-1/2 max-phone:after:bottom-auto max-phone:after:h-touch max-phone:after:-translate-y-1/2"
      >
        {far.key === null ? null : (
          <span className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
            {far.key}
          </span>
        )}
        <span className={cn('min-w-0 truncate', done && 'text-ink-tertiary')}>{far.title}</span>
        {far.archived ? (
          <span className="shrink-0 text-fine-loose text-ink-tertiary">
            {t('projects.links.archived')}
          </span>
        ) : null}
      </button>
      {far.projectName !== null && !far.archived && far.projectId !== projectId ? (
        <span
          className="max-w-progress shrink-0 truncate text-fine-loose text-ink-tertiary"
          title={far.projectName}
        >
          {far.projectName}
        </span>
      ) : null}
      {say.kind === 'yes' ? (
        <WorkIconButton
          glyph="close"
          size="sm"
          press="centred"
          label={t('projects.links.remove', { key: label })}
          className="opacity-0 group-focus-within/link:opacity-100 group-hover/link:opacity-100 max-phone:opacity-100"
          onClick={(event) => {
            onRemove('', event.currentTarget);
          }}
        />
      ) : say.kind === 'locked' ? (
        <WhoCanRemove label={t('projects.links.whoFor', { key: label })} words={say.words} />
      ) : null}
      {far.archived && group !== 'related' ? (
        <VisuallyHidden>
          {t('projects.links.archivedNote', { project: far.projectName ?? '' })}
        </VisuallyHidden>
      ) : null}
    </li>
  );
};

/** The lock a person who may not remove a blocking link sees: it says who may, and sends nothing. */
const WhoCanRemove = ({
  label,
  words,
}: {
  readonly label: string;
  readonly words: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <WorkIconButton
          glyph="lock"
          size="sm"
          press="centred"
          label={label}
          aria-disabled="true"
          aria-haspopup="dialog"
          className="text-ink-tertiary"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('projects.links.who.title')}
          className={cn(workMenuContentClasses, 'max-w-tip p-3')}
        >
          <p className="m-0 text-control font-semibold text-ink">{t('projects.links.who.title')}</p>
          <p className="m-0 mt-1 text-meta text-ink-secondary">{words}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

/** A result of the find: an item of this project or another, with why it cannot be picked where it cannot. */
interface Found {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly projectId: string | null;
  readonly projectName: string;
  readonly why: string | null;
}

type LinkKind = 'blocked_by' | 'blocks' | 'relates';
const KINDS: readonly { readonly kind: LinkKind; readonly label: string }[] = [
  { kind: 'blocked_by', label: 'projects.links.kind.blockedBy' },
  { kind: 'blocks', label: 'projects.links.kind.blocks' },
  { kind: 'relates', label: 'projects.links.kind.related' },
];

/** A refusal said in the popover. */
type Refusal =
  | {
      readonly kind: 'cycle';
      readonly path: readonly { readonly id: string; readonly name: string }[];
    }
  | { readonly kind: 'words'; readonly words: string };

/** Why the link was refused; for a cycle, the items that would wait on each other, in order. */
const RefusalNote = ({ refusal }: { readonly refusal: Refusal }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div role="alert" className="rounded-row bg-pill-red-bg px-3 py-2 text-meta text-pill-red-ink">
      {refusal.kind === 'words' ? (
        refusal.words
      ) : (
        <>
          <b className="font-semibold">{t('projects.links.cycle')}</b>
          <span className="text-ink-secondary"> {t('projects.links.cycleWhy')}</span>
          <ol
            aria-label={t('projects.links.cycleLabel')}
            className="m-0 mt-2 list-decimal pl-5 text-ink-secondary"
          >
            {refusal.path.map((step, at) => (
              <li key={step.id}>
                {step.name}
                <span className="text-ink-tertiary">
                  {' '}
                  {t(
                    at === refusal.path.length - 1
                      ? 'projects.links.wouldWaitOn'
                      : 'projects.links.waitsOn',
                  )}
                </span>
              </li>
            ))}
          </ol>
          <span className="mt-2 block text-ink-secondary">{t('projects.links.cycleFix')}</span>
        </>
      )}
    </div>
  );
};

const AddLink = ({
  work,
  item,
  links,
  onLinked,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly links: WorkItemLinks;
  readonly onLinked: (linkId: string) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const describe = useDescribeFailure();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LinkKind>('blocked_by');
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The server is asked once the person pauses; a newer word drops the older question.
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(typed.trim());
    }, FIND_PAUSE_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [typed]);
  const projects = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'link-projects'],
    queryFn: ({ signal }): Promise<ProjectPage> => api.projects(workspace.id, {}, signal),
    enabled: open,
  });
  // What is asked of the server: a key, or the newest page whatever words filter it here.
  const search = KEY_PATTERN.test(asked) ? asked.toUpperCase() : 'newest';
  const remote = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'link-find', search],
    queryFn: ({ signal }) =>
      api.workItems(
        workspace.id,
        KEY_PATTERN.test(asked) ? { key: asked.toUpperCase() } : { limit: FIND_RECENT },
        signal,
      ),
    enabled: open,
  });

  const linked = useMemo(
    () =>
      new Set(
        [...links.blockedBy, ...links.blocks, ...links.related].map((entry) => entry.item.id),
      ),
    [links],
  );
  const all = work.allItems ?? work.items;
  const below = useMemo(() => branchOf(all, item.id), [all, item.id]);
  const above = useMemo(() => {
    const byId = new Map(all.map((each) => [each.id, each]));
    const held = new Set<string>();
    for (let at = item.parentId === null ? undefined : byId.get(item.parentId); at !== undefined;) {
      held.add(at.id);
      at = at.parentId === null ? undefined : byId.get(at.parentId);
    }
    return held;
  }, [all, item.parentId]);
  const whyOf = (id: string): string | null =>
    id === item.id
      ? t('projects.links.why.self')
      : linked.has(id)
        ? t('projects.links.why.linked')
        : above.has(id)
          ? t('projects.links.why.holds')
          : below.has(id)
            ? t('projects.links.why.under')
            : null;

  const keyOfProject = (projectId: string | null): string | undefined =>
    projects.data?.data.find((project) => project.id === projectId)?.key;
  const nameOfProject = (projectId: string | null): string =>
    projects.data?.data.find((project) => project.id === projectId)?.name ?? '';

  const results = useMemo((): readonly Found[] => {
    const query = searchFold(typed.trim());
    const here: Found[] = (
      query === ''
        ? []
        : all.filter(
            (each) =>
              searchFold(each.title).includes(query) ||
              searchFold(itemKeyOf(work.project.key, each.number)).startsWith(query),
          )
    ).map((each) => ({
      id: each.id,
      key: itemKeyOf(work.project.key, each.number),
      title: each.title,
      projectId: work.project.id,
      projectName: work.project.name,
      why: whyOf(each.id),
    }));
    const fromServer = (remote.data?.data ?? []).filter(
      (each: WorkItem) =>
        (query === '' || each.projectId !== work.project.id) &&
        (query === '' || KEY_PATTERN.test(typed.trim()) || searchFold(each.title).includes(query)),
    );
    const there: Found[] = fromServer
      .slice(0, query === '' ? RECENT_SHOWN : undefined)
      .map((each) => {
        const projectKey = keyOfProject(each.projectId);
        return {
          id: each.id,
          key:
            projectKey === undefined || each.number === null
              ? ''
              : itemKeyOf(projectKey, each.number),
          title: each.title,
          projectId: each.projectId,
          projectName:
            each.projectId === null ? t('projects.links.noProject') : nameOfProject(each.projectId),
          why: whyOf(each.id),
        };
      });
    const seen = new Set(here.map((each) => each.id));
    return [...here, ...there.filter((each) => !seen.has(each.id))];
  }, [typed, all, remote.data, projects.data, linked, above, below, work.project]);

  const pickable = results.filter((each) => each.why === null);
  const resultId = (id: string): string => `${listId}-${id}`;
  const { active, activeId, setActive, watchField, walk } = useActiveOption({
    count: pickable.length,
    idOf: (at) => resultId(pickable[at]?.id ?? ''),
    keyOf: (at) => pickable[at]?.id ?? '',
    search,
  });
  const takeField = useCallback(
    (element: HTMLInputElement | null) => {
      field.current = element;
      return watchField(element);
    },
    [watchField],
  );
  const chosen = pickable[active];

  const close = (): void => {
    setOpen(false);
    setTyped('');
    setAsked('');
    setActive(0);
    setRefusal(null);
  };
  const refusalOf = (failure: unknown, other: Found): Refusal => {
    if (!isApiError(failure)) return { kind: 'words', words: describe(failure) };
    if (failure.code === 'LINK_CYCLE' && failure.cycle !== null)
      return {
        kind: 'cycle',
        path: failure.cycle.map((step) => ({ id: step.id, name: nameOf(step) })),
      };
    if (failure.code === 'LINK_EXISTS') {
      const link = failure.existingLink;
      const named = (id: string): string =>
        id === item.id
          ? itemKeyOf(work.project.key, item.number) || item.title
          : other.key || other.title;
      return {
        kind: 'words',
        words:
          link?.kind === 'blocks'
            ? t('projects.links.exists', { a: named(link.sourceId), b: named(link.targetId) })
            : t('projects.links.existsRelated'),
      };
    }
    if (failure.code === 'VALIDATION_FAILED')
      return { kind: 'words', words: t('projects.links.ancestor') };
    if (failure.code === 'LINKS_LIMIT') return { kind: 'words', words: t('projects.links.limit') };
    if (failure.code === 'WAIT_GRAPH_TOO_LARGE')
      return { kind: 'words', words: t('projects.links.tooLarge') };
    return { kind: 'words', words: describe(failure) };
  };
  const pick = (other: Found): void => {
    if (busy || other.why !== null) return;
    setBusy(true);
    setRefusal(null);
    api.createLink(workspace.id, item.id, { kind, otherId: other.id }).then(
      async (link) => {
        setBusy(false);
        close();
        await onLinked(link.id);
      },
      (failure: unknown) => {
        setBusy(false);
        setRefusal(refusalOf(failure, other));
      },
    );
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (walk(event) || event.key !== 'Enter') return;
    event.preventDefault();
    if (chosen !== undefined) pick(chosen);
  };
  const onKindKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const at = KINDS.findIndex((each) => each.kind === kind);
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const nextAt = (at + step + KINDS.length) % KINDS.length;
    const next = KINDS[nextAt];
    if (next === undefined) return;
    setKind(next.kind);
    // A radio group's focus goes with its choice: the checked one is the group's only tab stop.
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[nextAt]?.focus();
  };

  // Grouped by project, this project first, as the find reads them.
  const groups = useMemo(() => {
    const byProject = new Map<string, Found[]>();
    for (const each of results) {
      const name =
        each.projectId === work.project.id ? t('projects.links.thisProject') : each.projectName;
      byProject.set(name, [...(byProject.get(name) ?? []), each]);
    }
    return [...byProject];
  }, [results, work.project.id, t]);
  const loading = remote.isPending && typed.trim() !== '' && results.length === 0;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
    >
      <Popover.Trigger asChild>
        <WorkButton
          tier="ghost"
          height="small"
          press="grown"
          phone="touch"
          glyph="plus"
          data-add-link=""
          className="ml-auto"
        >
          {t('projects.links.add')}
        </WorkButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('projects.links.add')}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            field.current?.focus();
          }}
          className={cn(
            workMenuContentClasses,
            'flex w-filter-panel max-w-full flex-col gap-2 p-2',
          )}
        >
          <div
            role="radiogroup"
            aria-label={t('projects.links.kind.label')}
            onKeyDown={onKindKey}
            className="grid h-8 grid-cols-3 gap-0-5 rounded-row bg-surface-well p-0-5"
          >
            {KINDS.map((each) => (
              <button
                key={each.kind}
                type="button"
                role="radio"
                aria-checked={kind === each.kind}
                tabIndex={kind === each.kind ? 0 : -1}
                onClick={() => {
                  setKind(each.kind);
                  setRefusal(null);
                }}
                className={cn(
                  'chosen-forced h-7 rounded-md text-control font-medium transition-colors duration-hover ease-standard max-phone:h-touch',
                  kind === each.kind
                    ? 'bg-table-surface text-ink shadow-raised-edge'
                    : 'text-ink-secondary hover:text-ink',
                )}
              >
                {t(each.label as 'projects.links.kind.blockedBy')}
              </button>
            ))}
          </div>
          <input
            ref={takeField}
            type="text"
            role="combobox"
            aria-label={t('projects.links.find')}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder={t('projects.links.find')}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(0);
              setRefusal(null);
            }}
            onKeyDown={onKeyDown}
            className="h-control w-full rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-field px-3 text-control text-ink outline-none placeholder:text-ink-tertiary hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface max-phone:h-touch coarse:h-touch"
          />
          {refusal === null ? null : <RefusalNote refusal={refusal} />}
          <div
            id={listId}
            role="listbox"
            aria-label={t('projects.links.find')}
            className="max-h-palette-list overflow-y-auto"
          >
            {typed.trim() === '' && groups.length > 0 ? (
              <div className="px-3 py-1 text-fine-loose font-medium text-ink-tertiary">
                {t('projects.links.recent')}
              </div>
            ) : null}
            {groups.map(([name, found]) => (
              <div key={name} role="group" aria-label={name}>
                {typed.trim() === '' ? null : (
                  <div className="px-3 py-1 text-fine-loose font-medium text-ink-tertiary">
                    {name}
                  </div>
                )}
                {found.map((each) => (
                  <div
                    key={each.id}
                    id={resultId(each.id)}
                    role="option"
                    aria-disabled={each.why !== null || undefined}
                    data-highlighted={each.id === chosen?.id ? '' : undefined}
                    onPointerDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      pick(each);
                    }}
                    className={cn(
                      'reached-forced flex h-control cursor-pointer items-center gap-2 rounded-md px-3 text-control text-ink data-[highlighted]:bg-surface-well max-phone:h-touch coarse:h-touch',
                      each.why !== null && 'cursor-not-allowed text-ink-faint',
                    )}
                  >
                    {each.key === '' ? null : (
                      <span className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                        {each.key}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{each.title}</span>
                    {each.why === null ? null : (
                      <span className="shrink-0 text-fine-loose text-ink-secondary">
                        {each.why}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {loading ? (
            <div aria-hidden="true" className="flex flex-col gap-1">
              {[0, 1, 2].map((at) => (
                <span key={at} className="h-control skeleton-shimmer rounded-md" />
              ))}
            </div>
          ) : failureInPlace(remote) ? (
            <p
              role="status"
              className="m-0 flex items-center gap-2 px-3 text-meta text-pill-red-ink"
            >
              {t('projects.links.searchFailed')}
              <WorkButton
                tier="ghost"
                height="small"
                press="grown"
                onClick={() => {
                  void remote.refetch();
                }}
              >
                {t('projects.action.retry')}
              </WorkButton>
            </p>
          ) : typed.trim() !== '' && results.length === 0 && !remote.isPending ? (
            <p role="status" className="m-0 px-3 py-2 text-meta text-ink-tertiary">
              {t('projects.links.noMatch', { q: typed.trim() })}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
