/**
 * New item, in full (addendum Q6; the owner, 2026-12-08): a dialog over the Overview, and over a project's screen from its New
 * item button — Title, then its description written formatted, then Project, Type, Status, Assignee, Due, Priority and, in a
 * project, where it goes (Under); Create, or Create and add another (⌘/Ctrl Enter, as the dialog has always kept itself open
 * by), which keeps the dialog and every choice for the next one, emptying the title and the description. Only what the person chose is sent: a project's first open status, nobody, no date and no priority are the
 * server's own. The item made is said with Open, and where it went (No project by name), and the person stays where they were.
 * In a project its work goes into the current stage unless another place is chosen. Whatever was begun and closed unmade
 * (Escape, Cancel, a click outside) is back when the dialog opens again (r5 R7).
 *
 * The quick ways stay quick: C on a project's screen and a row's add line add by title alone (`tree-add-item.tsx`).
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useRef, useState } from 'react';
import {
  itemKeyOf,
  WORK_ITEM_BODY_MAX,
  type CreateWorkItemRequest,
  type WorkspaceMember,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { openerOf } from '../../ui/dialog';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { DescriptionEditor } from './description-editor';
import { useCreateItem, useNewTitle } from './item-change';
import { useProjectOverview } from './overview-query';
import { ActionButton, createLabels } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { DayPicker } from './parts/day-picker';
import { Face } from './parts/face';
import { PersonPicker } from './parts/person-picker';
import {
  DOT_TEXT,
  PRIORITIES_MOST_FIRST,
  PriorityMark,
  StatusGlyph,
  hueOfTone,
} from './parts/pill';
import { PlacePicker } from './parts/place-picker';
import { InWorkDialog, WorkButton } from './parts/work-button';
import { workDialogOverlayClasses } from './parts/work-dialog';
import { FieldError, compactFieldClasses } from './parts/work-field';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel } from './parts/work-menu';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { projectSnapshotQuery } from './project-store';
import {
  allowedParentsOfNew,
  currentStageOf,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  typesToAdd,
  useProject,
  useWorkRights,
} from './project-work';
import { knownPeople, useProjectsApi } from './projects-api';
import { bodyProblem, characters, titleProblem } from './work-item-text';
import { useToday } from './today';
import { shortDay } from './health-words';

const NO_MEMBERS: readonly WorkspaceMember[] = [];

/** A new item's description before anything is written in it. */
const NO_DESCRIPTION = { text: '', format: 'markdown' } as const;

/** No project chosen: the item is made in no project, with no type, as No project's add line makes it. */
const NO_PROJECT = '';

/** Where its work goes in a project: the current stage until the person chooses a parent, or the top (`null`). */
type Placing = 'current-stage' | { readonly parentId: string | null };
const CURRENT_STAGE: Placing = 'current-stage';

/** What the dialog held when it closed with a title not made, and what it opens on. */
interface Draft {
  readonly title: string;
  readonly projectId: string;
  readonly typeId: string | null;
  readonly statusId: string | null;
  readonly assigneeId: string | null;
  readonly dueOn: string | null;
  readonly priority: WorkItemPriority;
  readonly place: Placing;
  readonly body: string;
}

const EMPTY: Omit<Draft, 'title' | 'projectId' | 'typeId'> = {
  statusId: null,
  assigneeId: null,
  dueOn: null,
  priority: 'none',
  place: CURRENT_STAGE,
  body: '',
};

/**
 * Drafts by person and workspace, for the page's life: no free text is written to the browser's storage, and whoever signs in
 * next in this tab finds none of another's.
 */
const drafts = new Map<string, Draft>();

/** A field drawn as a select: the chosen value with its glyph and a chevron, opening its menu. */
const SelectButton = ({
  glyph,
  children,
  className,
  ...rest
}: React.ComponentPropsWithoutRef<'button'> & {
  readonly glyph: React.ReactNode;
}): React.JSX.Element => (
  <button
    {...rest}
    type="button"
    className={cn(
      compactFieldClasses,
      // Drawn as a field, focused as one (addendum Q6): its edge turns the accent, with no ring round it.
      'group flex items-center gap-2 text-left max-narrow:h-touch disabled:cursor-not-allowed disabled:text-ink-tertiary',
      className,
    )}
  >
    <span className="inline-flex shrink-0 text-ink-tertiary">{glyph}</span>
    <span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
    <WorkGlyph
      name="chevron"
      size="sm"
      className="shrink-0 text-ink-tertiary transition-transform duration-hover ease-standard group-hover:translate-y-0-5 group-data-[state=open]:translate-y-0-5 motion-reduce:transform-none"
    />
  </button>
);

/** A field's name over its value, as the dialog's fields are labelled. */
const Field = ({
  label,
  id,
  wide = false,
  children,
}: {
  readonly label: string;
  readonly id?: string;
  readonly wide?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className={cn('flex min-w-0 flex-col gap-2', wide && 'col-span-2 max-phone:col-span-1')}>
    <span id={id} className="text-fine-loose font-medium text-ink-secondary">
      {label}
    </span>
    {children}
  </div>
);

const NewItemDialog = ({
  onClose,
  projectId: askedProject,
  typeId: askedType,
  assigneeId: askedAssignee,
}: {
  readonly onClose: () => void;
  /** The project it opens on (a project's screen), else the last draft's, else No project. */
  readonly projectId?: string;
  /** The type it opens on (the New item button's remembered kind). */
  readonly typeId?: string;
  /** Whom it opens assigned to where no draft says (My work's: the person, so the new item is theirs to plan). */
  readonly assigneeId?: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const today = useToday();
  const titleId = useId();
  const reasonId = useId();
  const bodyId = useId();
  // What opened it, read as it first draws: the title's autofocus moves the focus into the dialog before Radix's open
  // focus runs, so asking then would find the title, and the focus went nowhere when it closed.
  const [opener] = useState(() => openerOf(document.activeElement));
  const returnTo = useRef<HTMLElement | null>(opener);
  // How to find the opener again if what drew it drew a new one meanwhile (the toolbar's split button does): the same kind of
  // control with the same name, where the opener was (audit F11).
  const [openerName] = useState(() =>
    opener === null
      ? null
      : {
          tag: opener.tagName,
          label: opener.getAttribute('aria-label'),
          words: opener.textContent.trim(),
          within: opener.closest('[data-screen], aside, main'),
        },
  );
  const backTo = (): HTMLElement | null => {
    const was = returnTo.current;
    if (was?.isConnected === true) return was;
    if (openerName === null) return null;
    const scope = openerName.within?.isConnected === true ? openerName.within : document;
    return (
      [...scope.querySelectorAll<HTMLElement>(openerName.tag)].find(
        (each) =>
          each.getAttribute('aria-label') === openerName.label &&
          each.textContent.trim() === openerName.words,
      ) ?? null
    );
  };
  const input = useRef<HTMLInputElement>(null);
  const { user } = useSession();
  const draftKey = `${user.id}.${workspace.id}`;
  const [begun] = useState(() => {
    const kept = drafts.get(draftKey);
    // Opened from a project's screen, it opens there: a draft begun elsewhere keeps only its words.
    if (askedProject === undefined || kept === undefined || kept.projectId === askedProject)
      return kept;
    return { ...kept, ...EMPTY, body: kept.body, projectId: askedProject, typeId: null };
  });
  const title = useNewTitle(t, begun?.title);
  const { create } = useCreateItem(title);
  const rows = useProjectOverview().data?.rows ?? [];
  const members = useMembers(workspace.id).data ?? NO_MEMBERS;
  const [projectId, setProjectId] = useState(begun?.projectId ?? askedProject ?? NO_PROJECT);
  const projectRead = useProject(projectId);
  const project = projectRead.data;
  // The project's items as its screen holds them: read once where nothing holds them yet (the Overview), never read again
  // over a screen's own (its rows' changes are patched in place there).
  const snapshot = useQuery({
    ...projectSnapshotQuery(api, workspace.id, projectId),
    enabled: projectId !== NO_PROJECT,
    staleTime: Infinity,
  });
  const items: readonly SnapshotItem[] = snapshot.data?.items ?? [];
  const cycle = useActionCycle();
  const made = useRef(false);
  const rights = useWorkRights(project);
  const types = project === undefined ? [] : typesToAdd(project, rights);
  // The kind New item was pressed for wins over a draft's: it is what the person just asked for.
  const [chosenType, setChosenType] = useState<string | null>(askedType ?? begun?.typeId ?? null);
  const [statusId, setStatusId] = useState(begun?.statusId ?? EMPTY.statusId);
  const [assigneeId, setAssigneeId] = useState(
    begun?.assigneeId ?? askedAssignee ?? EMPTY.assigneeId,
  );
  const [dueOn, setDueOn] = useState(begun?.dueOn ?? EMPTY.dueOn);
  const [priority, setPriority] = useState<WorkItemPriority>(begun?.priority ?? EMPTY.priority);
  const [place, setPlace] = useState<Placing>(begun?.place ?? EMPTY.place);
  const [body, setBody] = useState(begun?.body ?? EMPTY.body);
  // A project's first type of work unless another was chosen; No project has none.
  const type =
    types.find((each) => each.id === chosenType) ??
    types.find((each) => !each.contains) ??
    types[0];
  const inProject = projectId !== NO_PROJECT && project !== undefined;
  const projectName =
    projectId === NO_PROJECT
      ? t('projects.none.title')
      : (rows.find((row) => row.projectId === projectId)?.name ?? project?.name ?? '');
  // A project's types are read once it is chosen, and its items for where the work goes: Create waits for both.
  const ready = projectId === NO_PROJECT || (type !== undefined && snapshot.data !== undefined);
  const bodyTooLong = bodyProblem(body) === 'tooLong';

  const statuses = project?.statuses ?? [];
  // What the server gives an item made with no status: the project's first open one.
  const firstOpen = statuses.find((each) => each.category === 'open');
  const status = statuses.find((each) => each.id === statusId) ?? firstOpen;
  // Held across draws: a new list each draw made the assignee picker work its choices out again on every key typed.
  const people = useMemo(
    () => knownPeople(members, project?.people) ?? [],
    [members, project?.people],
  );
  const assignee = people.find((person) => person.id === assigneeId);

  // Where it may go is worked out once its picker opens, as the panel's are: two walks of every item, not one per key typed.
  const [placesAsked, setPlacesAsked] = useState(false);
  const places = useMemo(
    () =>
      placesAsked && project !== undefined && type !== undefined
        ? placesInPlanOrder(project, items, allowedParentsOfNew(type, items))
        : [],
    [placesAsked, project, type, items],
  );
  const currentStage = useMemo(
    () => (project === undefined ? undefined : currentStageOf(project, items)),
    [project, items],
  );
  const parentId = place === CURRENT_STAGE ? currentStage?.id : (place.parentId ?? undefined);
  const placeItem = items.find((each) => each.id === parentId);
  // A project with stages calls the way out of them No stage; one without, the top of the project (as the panel does).
  const containerType = project?.types.find((each) => each.contains);
  const topWords =
    containerType === undefined
      ? t('projects.panel.parent.none')
      : noContainerWords(t, locale, containerType);

  /** Closed by the person: what was begun is kept with its choices; an empty title forgets them. */
  const dismiss = (): void => {
    // Made, and only waiting for Created to be read: nothing is left to keep as a draft.
    if (made.current) {
      onClose();
      return;
    }
    if (title.title.trim() === '' && body.trim() === '') drafts.delete(draftKey);
    else
      drafts.set(draftKey, {
        title: title.title,
        projectId,
        typeId: chosenType,
        statusId,
        assigneeId,
        dueOn,
        priority,
        place,
        body,
      });
    onClose();
  };

  /** What is sent: the title and the project's place, then only what the person chose. */
  const requestOf = (asked: string): CreateWorkItemRequest => {
    const chosen: CreateWorkItemRequest = {
      title: asked,
      ...(body.trim() === '' ? {} : { body, bodyFormat: 'markdown' as const }),
      ...(priority === 'none' ? {} : { priority }),
      ...(assigneeId === null ? {} : { assigneeId }),
      ...(dueOn === null ? {} : { dueOn }),
    };
    if (!inProject || type === undefined) return chosen;
    return {
      ...chosen,
      projectId: project.id,
      typeId: type.id,
      ...(type.contains || parentId === undefined ? {} : { parentId }),
      ...(statusId === null ? {} : { statusId }),
    };
  };

  /** Makes the item. Settles when the server has answered, made or refused (each said in a toast), for Create to show. */
  const make = async (keepOpen: boolean): Promise<void> => {
    await new Promise<void>((resolve, reject) => {
      // Set inside `create` as it sends: an object, as the type checker cannot see a callback write a plain local.
      const sent = { asked: false };
      create(
        (asked): CreateWorkItemRequest => {
          sent.asked = true;
          return requestOf(asked);
        },
        {
          failed: (failure) => {
            reject(failure instanceof Error ? failure : new Error('refused'));
            return {
              tone: 'error',
              message: `${t('projects.items.new.failed')} ${describe(failure)}`,
              ...requestDetail(t, failure),
            };
          },
          made: async (item) => {
            resolve();
            // Closed once Created has shown (the press's `afterDone`): a refusal gives the title back to the field, which is
            // still there. Made, it is no draft.
            drafts.delete(draftKey);
            made.current = !keepOpen;
            if (keepOpen) setBody('');
            await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
            show({
              glyph: 'check',
              message: !inProject
                ? t('projects.newItem.addedNoProject', { title: item.title })
                : item.number === null
                  ? t('projects.work.addedTitled', { title: item.title })
                  : t('projects.work.added', { key: itemKeyOf(project.key, item.number) }),
              actionLabel: t('projects.newProject.open'),
              onAction: (): void => {
                navigate(href('workItem', { slug: workspace.slug, itemId: item.id }));
              },
            });
          },
        },
      );
      if (!sent.asked) reject(new Error('no title'));
    });
    if (keepOpen) input.current?.focus();
  };

  const submit = (keepOpen: boolean): void => {
    if (!ready) return;
    // A title that may not be sent is said under the field, and nothing is asked of the server.
    if (titleProblem(title.title) !== null) {
      title.take();
      input.current?.focus();
      return;
    }
    if (bodyTooLong) return;
    // A second Create while the first is on its way is ignored: it would make the item twice.
    cycle.press(() => make(keepOpen), keepOpen ? undefined : onClose);
  };

  const mac = currentPlatformIsMac();
  const anotherKeys = formatShortcut('Mod+Enter', mac);
  const glyphOf = (contains: boolean | undefined): WorkGlyphName =>
    contains === true ? 'flag' : 'task';

  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <RadixDialog.Portal>
        <InWorkDialog.Provider value>
          <RadixDialog.Overlay className={workDialogOverlayClasses}>
            <RadixDialog.Content
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                const back = backTo();
                if (back === null) return;
                event.preventDefault();
                back.focus();
              }}
              className="flex max-h-full w-full max-w-dialog flex-col overflow-y-auto rounded-2xl bg-table-surface text-ink shadow-float-edge outline-none animate-work-dialog-in max-phone:max-w-none max-phone:rounded-b-none"
            >
              <form
                className="flex flex-col gap-4 px-5 pt-4-5 pb-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  submit(false);
                }}
                onKeyDown={(event) => {
                  // ⌘/Ctrl Enter creates and keeps the dialog open for the next one.
                  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
                  event.preventDefault();
                  submit(true);
                }}
              >
                <RadixDialog.Title className="m-0 text-title text-ink">
                  {t('projects.toolbar.newItem')}
                </RadixDialog.Title>
                <label className="flex flex-col gap-2">
                  <span id={titleId} className="text-fine-loose font-medium text-ink-secondary">
                    {t('projects.newItem.title')}
                  </span>
                  <input
                    ref={input}
                    // The dialog opens to be typed in: New item asked for it.
                    autoFocus
                    value={title.title}
                    autoComplete="off"
                    aria-labelledby={titleId}
                    {...(title.reason === null
                      ? {}
                      : { 'aria-invalid': true, 'aria-describedby': reasonId })}
                    onChange={(event) => {
                      title.change(event.target.value);
                    }}
                    onPaste={title.paste}
                    className={cn(compactFieldClasses, 'max-narrow:h-touch')}
                  />
                  {title.reason === null ? null : (
                    <FieldError id={reasonId}>{title.reason}</FieldError>
                  )}
                </label>
                <div className="flex flex-col">
                  <DescriptionEditor
                    heading={
                      <span className="text-fine-loose font-medium text-ink-secondary">
                        {t('projects.panel.description')}
                      </span>
                    }
                    // A new item's description is written in the editor: Markdown from the start (D-384).
                    source={NO_DESCRIPTION}
                    draft={body === '' ? null : { text: body, format: 'markdown' }}
                    maxLength={WORK_ITEM_BODY_MAX}
                    label={t('projects.panel.description')}
                    placeholder={t('projects.panel.description.placeholder')}
                    invalid={bodyTooLong}
                    describedBy={bodyTooLong ? bodyId : undefined}
                    onChange={(written) => {
                      setBody(written?.text ?? '');
                    }}
                    onLeave={() => undefined}
                    // Escape in the text closes the dialog as anywhere in it, keeping what was begun.
                    onEscape={dismiss}
                    framed
                  />
                  {bodyTooLong && (
                    <FieldError id={bodyId}>
                      {t('projects.items.body.tooLong', {
                        max: WORK_ITEM_BODY_MAX,
                        count: characters(body),
                      })}
                    </FieldError>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-3-5 max-phone:grid-cols-1">
                  <Field label={t('projects.newItem.project')}>
                    <WorkMenu
                      align="start"
                      label={t('projects.newItem.project')}
                      trigger={
                        <SelectButton
                          glyph={
                            <WorkGlyph
                              name={projectId === NO_PROJECT ? 'tray' : 'projects'}
                              size="sm"
                            />
                          }
                          aria-label={`${t('projects.newItem.project')}: ${projectName}`}
                        >
                          {projectName}
                        </SelectButton>
                      }
                    >
                      <WorkMenuChoice
                        checked={projectId === NO_PROJECT}
                        mark={<WorkGlyph name="tray" className="text-ink-tertiary" />}
                        onSelect={() => {
                          setProjectId(NO_PROJECT);
                          setChosenType(null);
                          setStatusId(null);
                          setPlace(CURRENT_STAGE);
                        }}
                      >
                        {t('projects.none.title')}
                      </WorkMenuChoice>
                      {rows.map((row) => (
                        <WorkMenuChoice
                          key={row.projectId}
                          checked={projectId === row.projectId}
                          mark={<WorkGlyph name="projects" className="text-ink-tertiary" />}
                          onSelect={() => {
                            if (row.projectId === projectId) return;
                            setProjectId(row.projectId);
                            setChosenType(null);
                            setStatusId(null);
                            setPlace(CURRENT_STAGE);
                          }}
                        >
                          {row.name}
                        </WorkMenuChoice>
                      ))}
                    </WorkMenu>
                  </Field>
                  <Field label={t('projects.newItem.type')}>
                    <WorkMenu
                      align="start"
                      label={t('projects.newItem.type')}
                      trigger={
                        <SelectButton
                          glyph={<WorkGlyph name={glyphOf(type?.contains)} size="sm" />}
                          aria-label={`${t('projects.newItem.type')}: ${type?.name ?? t('projects.newItem.item')}`}
                        >
                          {type?.name ?? t('projects.newItem.item')}
                        </SelectButton>
                      }
                    >
                      <WorkMenuLabel>{t('projects.newItem.type')}</WorkMenuLabel>
                      {types.length === 0 ? (
                        <WorkMenuChoice
                          checked
                          mark={<WorkGlyph name="task" className="text-ink-tertiary" />}
                          onSelect={() => undefined}
                        >
                          {t('projects.newItem.item')}
                        </WorkMenuChoice>
                      ) : (
                        types.map((each) => (
                          <WorkMenuChoice
                            key={each.id}
                            checked={each.id === type?.id}
                            mark={
                              <WorkGlyph
                                name={glyphOf(each.contains)}
                                className="text-ink-tertiary"
                              />
                            }
                            onSelect={() => {
                              setChosenType(each.id);
                            }}
                          >
                            {each.name}
                          </WorkMenuChoice>
                        ))
                      )}
                    </WorkMenu>
                  </Field>
                  {inProject && status !== undefined && (
                    <Field label={t('projects.panel.status')}>
                      <WorkMenu
                        align="start"
                        label={t('projects.panel.status')}
                        trigger={
                          <SelectButton
                            glyph={
                              <span className={DOT_TEXT[hueOfTone(status.tone)]}>
                                <StatusGlyph shape={status.glyph} size="sm" />
                              </span>
                            }
                            aria-label={`${t('projects.panel.status')}: ${status.name}`}
                          >
                            {status.name}
                          </SelectButton>
                        }
                      >
                        {statuses.map((each) => (
                          <WorkMenuChoice
                            key={each.id}
                            checked={each.id === status.id}
                            mark={
                              <span className={DOT_TEXT[hueOfTone(each.tone)]}>
                                <StatusGlyph shape={each.glyph} size="sm" />
                              </span>
                            }
                            onSelect={() => {
                              // The project's first open status is the server's own: not sent when chosen back.
                              setStatusId(each.id === firstOpen?.id ? null : each.id);
                            }}
                          >
                            {each.name}
                          </WorkMenuChoice>
                        ))}
                      </WorkMenu>
                    </Field>
                  )}
                  <Field label={t('projects.panel.assignee')}>
                    <PersonPicker
                      label={t('projects.panel.assignee')}
                      members={members}
                      meId={user.id}
                      leadId={project?.leadId ?? null}
                      value={assigneeId}
                      people={people}
                      onChange={setAssigneeId}
                      trigger={
                        <SelectButton
                          glyph={
                            assignee === undefined ? (
                              <WorkGlyph name="user" size="sm" />
                            ) : (
                              <Face
                                name={assignee.displayName}
                                username={assignee.username}
                                size="xs"
                              />
                            )
                          }
                          aria-label={`${t('projects.panel.assignee')}: ${assignee?.displayName ?? t('projects.items.nobody')}`}
                        >
                          {assignee?.displayName ?? (
                            <span className="text-ink-tertiary">{t('projects.items.nobody')}</span>
                          )}
                        </SelectButton>
                      }
                    />
                  </Field>
                  <Field label={t('projects.panel.due')}>
                    <DayPicker
                      label={t('projects.panel.due')}
                      value={dueOn}
                      today={today}
                      onChange={setDueOn}
                      trigger={
                        <SelectButton
                          glyph={<WorkGlyph name="calendar" size="sm" />}
                          aria-label={`${t('projects.panel.due')}: ${dueOn === null ? t('projects.day.none') : shortDay(locale, dueOn)}`}
                        >
                          {dueOn === null ? (
                            <span className="text-ink-tertiary">{t('projects.day.none')}</span>
                          ) : (
                            <span className="tabular-nums">{shortDay(locale, dueOn)}</span>
                          )}
                        </SelectButton>
                      }
                    />
                  </Field>
                  <Field label={t('projects.panel.priority')}>
                    <WorkMenu
                      align="start"
                      label={t('projects.panel.priority')}
                      trigger={
                        <SelectButton
                          glyph={
                            <PriorityMark
                              priority={priority}
                              label={t(`projects.priority.${priority}`)}
                            />
                          }
                          aria-label={`${t('projects.panel.priority')}: ${t(`projects.priority.${priority}`)}`}
                        >
                          {t(`projects.priority.${priority}`)}
                        </SelectButton>
                      }
                    >
                      {PRIORITIES_MOST_FIRST.map((each) => (
                        <WorkMenuChoice
                          key={each}
                          checked={priority === each}
                          onSelect={() => {
                            setPriority(each);
                          }}
                        >
                          {t(`projects.priority.${each}`)}
                        </WorkMenuChoice>
                      ))}
                    </WorkMenu>
                  </Field>
                  {inProject && type !== undefined && !type.contains && (
                    <Field label={t('projects.panel.parent')}>
                      <PlacePicker
                        label={t('projects.panel.parent')}
                        projectKey={project.key}
                        places={places}
                        outLabel={topWords}
                        value={parentId ?? null}
                        onOpenChange={(open) => {
                          if (open) setPlacesAsked(true);
                        }}
                        onChange={(next) => {
                          setPlace(next === currentStage?.id ? CURRENT_STAGE : { parentId: next });
                        }}
                        trigger={
                          <SelectButton
                            glyph={
                              <WorkGlyph
                                name={
                                  placeItem !== undefined && isContainer(project, placeItem)
                                    ? 'flag'
                                    : 'sub'
                                }
                                size="sm"
                              />
                            }
                            aria-label={`${t('projects.panel.parent')}: ${placeItem?.title ?? topWords}`}
                          >
                            {placeItem?.title ?? (
                              <span className="text-ink-tertiary">{topWords}</span>
                            )}
                          </SelectButton>
                        }
                      />
                    </Field>
                  )}
                </div>
                {projectRead.isError || snapshot.isError ? (
                  <FieldError>{t('projects.newItem.projectFailed')}</FieldError>
                ) : null}
                {/* On a phone the sheet scrolls under its buttons, which stay in reach at its foot. */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t-hairline border-table-divider pt-4 max-phone:sticky max-phone:bottom-0 max-phone:bg-table-surface max-phone:pb-4">
                  <RadixDialog.Close asChild>
                    <WorkButton tier="ghost" height="primary" className="mr-auto">
                      {t('common.cancel')}
                    </WorkButton>
                  </RadixDialog.Close>
                  <WorkButton
                    tier="secondary"
                    height="primary"
                    // Not while an item is on its way: a second press would make it twice (the cycle ignores it unsaid).
                    disabled={!ready || cycle.phase === 'waiting' || cycle.phase === 'pending'}
                    aria-keyshortcuts={mac ? 'Meta+Enter' : 'Control+Enter'}
                    onClick={() => {
                      submit(true);
                    }}
                  >
                    {t('projects.newItem.createAnother')}
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-flex items-center gap-0-5 max-phone:hidden"
                    >
                      {anotherKeys.map((cap) => (
                        <kbd
                          key={cap}
                          className="inline-grid h-kbd min-w-kbd place-items-center rounded-check bg-surface-well px-1 font-sans text-door text-ink-tertiary"
                        >
                          {cap}
                        </kbd>
                      ))}
                    </span>
                  </WorkButton>
                  <ActionButton
                    type="submit"
                    cycle={cycle}
                    disabled={!ready}
                    labels={createLabels(t)}
                    toastSaysDone
                  >
                    {t('projects.newItem.create')}
                  </ActionButton>
                </div>
              </form>
            </RadixDialog.Content>
          </RadixDialog.Overlay>
        </InWorkDialog.Provider>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};

export default NewItemDialog;
