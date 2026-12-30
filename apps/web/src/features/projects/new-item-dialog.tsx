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
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import {
  WORK_ITEM_BODY_MAX,
  type CreateWorkItemRequest,
  type ItemTemplate,
  type WorkspaceMember,
  type SnapshotItem,
} from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import { SHEET_BUTTONS, roomOverFoot, sheetAtFoot } from '../../ui/window-foot';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { DescriptionEditor } from './description-editor';
import { useCreateItem, useNewTitle } from './item-change';
import { useProjectOverview } from './overview-query';
import { ActionButton, createLabels } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { DayPicker } from './parts/day-picker';
import {
  AssigneeField,
  NO_PROJECT,
  PickerField as Field,
  PriorityPicker,
  ProjectPicker,
  SelectButton,
  StatusPicker,
  TypePicker,
} from './parts/item-pickers';
import { PlacePicker } from './parts/place-picker';
import { InWorkDialog, WorkButton } from './parts/work-button';
import { workDialogOverlayClasses } from './parts/work-dialog';
import { FieldError, compactFieldClasses } from './parts/work-field';
import { WorkGlyph } from './parts/work-glyph';
import { TemplateChoice } from './item-templates/template-choice';
import { TemplateNote } from './item-templates/template-note';
import { useTemplateFill } from './item-templates/use-template-fill';
import { useTemplateMake } from './item-templates/use-template-make';
import type { ItemWindowFields } from './item-templates/template-fill';
import { madeWords, type MadeItem } from './item-templates/made-words';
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
import { useMakeItem } from './make-item';
import { bodyProblem, characters, titleProblem } from './work-item-text';
import { CURRENT_STAGE, EMPTY, drafts, openingOf, type Draft } from './new-item-draft';
import { useOpener } from './use-opener';
import { useToday } from './today';
import { shortDay } from './health-words';
import { whilePersonHere } from '../../lib/page-person';

const NO_MEMBERS: readonly WorkspaceMember[] = [];

/** The keys that press the button they stand on; a phone has none to press. */
const KeyCaps = ({ caps }: { readonly caps: readonly string[] }): React.JSX.Element => (
  <span aria-hidden="true" className="ml-1 inline-flex items-center gap-0-5 max-phone:hidden">
    {caps.map((cap) => (
      <kbd
        key={cap}
        className="inline-grid h-kbd min-w-kbd place-items-center rounded-check bg-surface-well px-1 font-sans text-door text-ink-tertiary"
      >
        {cap}
      </kbd>
    ))}
  </span>
);

const NewItemDialog = ({
  onClose,
  projectId: askedProject,
  typeId: askedType,
  assigneeId: askedAssignee,
  templateId: askedTemplate,
}: {
  readonly onClose: () => void;
  /** The project it opens on (a project's screen), else the last draft's, else No project. */
  readonly projectId?: string;
  /** The type it opens on (the New item button's remembered kind). */
  readonly typeId?: string;
  /** Whom it opens assigned to where no draft says (My work's: the person, so the new item is theirs to plan). */
  readonly assigneeId?: string;
  /** The template it opens on (New item's menu, the Templates window). */
  readonly templateId?: string;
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
  const backTo = useOpener();
  const input = useRef<HTMLInputElement>(null);
  const { user } = useSession();
  // Whose dialog it is, from its opening: it may close because they left.
  const [opensFor] = useState(whilePersonHere);
  const [begun] = useState(() =>
    openingOf(drafts.read(user.id, workspace.id), {
      projectId: askedProject,
      typeId: askedType,
      assigneeId: askedAssignee,
    }),
  );
  const title = useNewTitle(t, begun.title);
  const { createBy } = useCreateItem(title);
  const makeItem = useMakeItem();
  const rows = useProjectOverview().data?.rows ?? [];
  const members = useMembers(workspace.id).data ?? NO_MEMBERS;
  const [projectId, setProjectId] = useState(begun.projectId);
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
  const [chosenType, setChosenType] = useState(begun.typeId);
  const [statusId, setStatusId] = useState(begun.statusId);
  const [assigneeId, setAssigneeId] = useState(begun.assigneeId);
  const [dueOn, setDueOn] = useState(begun.dueOn);
  const [priority, setPriority] = useState(begun.priority);
  const [place, setPlace] = useState(begun.place);
  const [body, setBody] = useState(begun.body);
  const fieldsNow: ItemWindowFields = {
    title: title.title,
    body,
    priority,
    assigneeId,
    dueOn,
    typeId: chosenType,
    statusId,
  };
  const filling = useTemplateFill({
    projectId,
    opened: {
      title: '',
      body: EMPTY.body,
      priority: EMPTY.priority,
      assigneeId: askedAssignee ?? EMPTY.assigneeId,
      dueOn: EMPTY.dueOn,
      typeId: askedType ?? null,
      statusId: EMPTY.statusId,
    },
    begun: begun.template,
    asked: askedTemplate,
    now: fieldsNow,
    fill: (next) => {
      title.change(next.title);
      setBody(next.body);
      setPriority(next.priority);
      setAssigneeId(next.assigneeId);
      setDueOn(next.dueOn);
      setChosenType(next.typeId);
      setStatusId(next.statusId);
    },
  });
  const { template } = filling;
  const making = useTemplateMake(projectId, begun.making);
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
  const ready =
    filling.reading === null &&
    (projectId === NO_PROJECT || (type !== undefined && snapshot.data !== undefined));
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
  const parentId = place === 'current-stage' ? currentStage?.id : (place.parentId ?? undefined);
  const placeItem = items.find((each) => each.id === parentId);
  // A project with stages calls the way out of them No stage; one without, the top of the project (as the panel does).
  const containerType = project?.types.find((each) => each.contains);
  const topWords =
    containerType === undefined
      ? t('projects.panel.parent.none')
      : noContainerWords(t, locale, containerType);

  /** What stands in the window, as a draft; `sentTitle` is the title of a press, taken out of its field, unless another is there. */
  const draftNow = (sentTitle = ''): Draft => ({
    title: title.title === '' ? sentTitle : title.title,
    projectId,
    typeId: chosenType,
    statusId,
    assigneeId,
    dueOn,
    priority,
    place,
    body,
    template,
    making: making.unanswered(),
  });
  const keepOver = useEffectEvent((sentTitle: string): void => {
    if (opensFor()) drafts.keep(user.id, workspace.id, draftNow(sentTitle));
  });
  /** What was begun is kept with its choices; with nothing written, nothing is. */
  const keep = useEffectEvent((): void => {
    // Made, and only waiting for Created to be read: nothing is left to keep as a draft.
    if (made.current) return;
    // They have left and their drafts are forgotten: closing puts nothing back.
    if (!opensFor()) return;
    if (filling.written || making.unanswered() !== null)
      drafts.keep(user.id, workspace.id, draftNow());
    else drafts.drop(user.id, workspace.id);
  });
  // However it goes: closed, or left for another page by a press on a message's toast or by Back (#2474).
  useEffect(
    () => (): void => {
      keep();
    },
    [],
  );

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

  /** Its items from the template, of the type and the status the window shows. */
  const makeFrom = (from: ItemTemplate, asked: string): Promise<MadeItem> =>
    making.make(
      from,
      {
        ...fieldsNow,
        title: asked,
        typeId: type?.id ?? null,
        statusId: status?.id ?? null,
        parentId: type?.contains === true ? null : (parentId ?? null),
      },
      { today, firstStatusId: firstOpen?.id },
    );

  /** One an earlier press had made: it is opened, and what was written since is New item's draft. */
  const openEarlier = ({ item }: MadeItem, sentTitle: string): void => {
    keepOver(sentTitle);
    if (made.current) return;
    made.current = true;
    onClose();
    navigate(href('workItem', { slug: workspace.slug, itemId: item.id }));
  };

  // What is said of one item goes by one tag, so its being made takes the place of an earlier press's refusal.
  const madeSoFar = useRef(0);
  const saidTag = (): string => `${titleId}.${String(madeSoFar.current)}`;

  /** Makes the item. Settles when the server has answered, made or refused (each said in a toast), for Create to show. */
  const make = async (keepOpen: boolean): Promise<void> => {
    await new Promise<void>((resolve, reject) => {
      // Set inside `create` as it sends: an object, as the type checker cannot see a callback write a plain local.
      const sent = { title: '' };
      createBy(
        async (asked): Promise<MadeItem> => {
          sent.title = asked;
          return template !== null && inProject
            ? await makeFrom(template, asked)
            : {
                item: await makeItem(requestOf(asked)),
                under: 0,
                left: [],
                earlier: false,
              };
        },
        {
          failed: (failure) => {
            reject(failure instanceof Error ? failure : new Error('refused'));
            return {
              tone: 'error',
              tag: saidTag(),
              message: `${t('projects.items.new.failed')} ${describe(failure)}`,
              ...requestDetail(t, failure),
            };
          },
          made: async (madeNow) => {
            resolve();
            // Closed once Created has shown (the press's `afterDone`): a refusal gives the title back to the field, which is
            // still there. Made, it is no draft.
            if (madeNow.earlier) openEarlier(madeNow, sent.title);
            else {
              drafts.drop(user.id, workspace.id);
              made.current = !keepOpen;
              if (keepOpen) filling.next(body);
            }
            await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
            show({
              glyph: 'check',
              tag: saidTag(),
              ...madeWords(t, locale, madeNow, inProject ? project.key : null),
              ...(madeNow.earlier
                ? {}
                : {
                    actionLabel: t('projects.newProject.open'),
                    onAction: (): void => {
                      navigate(href('workItem', { slug: workspace.slug, itemId: madeNow.item.id }));
                    },
                  }),
            });
            madeSoFar.current += 1;
          },
        },
      );
      if (sent.title === '') reject(new Error('no title'));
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

  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <RadixDialog.Portal>
        <InWorkDialog.Provider value>
          <RadixDialog.Overlay className={workDialogOverlayClasses}>
            <RadixDialog.Content
              ref={sheetAtFoot}
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                const back = backTo();
                if (back === null) return;
                event.preventDefault();
                back.focus();
              }}
              className="flex max-h-full w-full max-w-dialog flex-col overflow-y-auto rounded-overlay card-edge-forced bg-table-surface text-ink shadow-float-edge outline-none animate-work-dialog-in max-phone:max-w-none max-phone:rounded-b-none"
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
                <div className="flex items-center justify-between gap-4">
                  <RadixDialog.Title className="m-0 shrink-0 text-dialog-title text-ink">
                    {t('projects.toolbar.newItem')}
                  </RadixDialog.Title>
                  {inProject ? (
                    // Taller than the title it stands beside, it takes no room of its own: nothing moves as the templates come.
                    <div className="-my-1 flex min-w-0 justify-end max-phone:-my-2-5">
                      <TemplateChoice project={project} filling={filling} />
                    </div>
                  ) : null}
                </div>
                {inProject ? <TemplateNote filling={filling} /> : null}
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
                    key={template?.id ?? ''}
                    source={filling.description}
                    draft={
                      body === filling.description.text ? null : { text: body, format: 'markdown' }
                    }
                    maxLength={WORK_ITEM_BODY_MAX}
                    label={t('projects.panel.description')}
                    placeholder={t('projects.panel.description.placeholder')}
                    invalid={bodyTooLong}
                    describedBy={bodyTooLong ? bodyId : undefined}
                    onChange={(written) => {
                      setBody(written?.text ?? filling.description.text);
                    }}
                    onLeave={() => undefined}
                    // Escape in the text closes the dialog as anywhere in it, keeping what was begun.
                    onEscape={onClose}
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
                    <ProjectPicker
                      projectId={projectId}
                      rows={rows}
                      name={projectName}
                      withNoProject
                      onChoose={(next) => {
                        // A template is one project's: its filling goes with it, and what the person wrote stays.
                        filling.leaveProject();
                        setProjectId(next);
                        setChosenType(null);
                        setStatusId(null);
                        setPlace(CURRENT_STAGE);
                      }}
                    />
                  </Field>
                  <Field label={t('projects.newItem.type')}>
                    <TypePicker types={types} type={type} onChoose={setChosenType} />
                  </Field>
                  {inProject && status !== undefined && (
                    <Field label={t('projects.panel.status')}>
                      <StatusPicker
                        statuses={statuses}
                        status={status}
                        onChoose={(each) => {
                          // The project's first open status is the server's own: not sent when chosen back.
                          setStatusId(each.id === firstOpen?.id ? null : each.id);
                        }}
                      />
                    </Field>
                  )}
                  <Field label={t('projects.panel.assignee')}>
                    <AssigneeField
                      members={members}
                      meId={user.id}
                      leadId={project?.leadId ?? null}
                      people={people}
                      assigneeId={assigneeId}
                      onChoose={setAssigneeId}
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
                    <PriorityPicker priority={priority} onChoose={setPriority} />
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
                <div
                  {...SHEET_BUTTONS}
                  ref={roomOverFoot}
                  className="flex flex-wrap items-center justify-end gap-2 border-t-hairline border-table-divider pt-4 max-phone:sticky max-phone:bottom-0 max-phone:bg-table-surface max-phone:pb-4"
                >
                  <RadixDialog.Close asChild>
                    <WorkButton tier="ghost" height="primary" phone="touch" className="mr-auto">
                      {t('common.cancel')}
                    </WorkButton>
                  </RadixDialog.Close>
                  <WorkButton
                    tier="secondary"
                    height="primary"
                    phone="touch"
                    // Not while an item is on its way: a second press would make it twice (the cycle ignores it unsaid).
                    disabled={!ready}
                    waiting={cycle.phase === 'waiting' || cycle.phase === 'pending'}
                    aria-keyshortcuts={mac ? 'Meta+Enter' : 'Control+Enter'}
                    onClick={() => {
                      submit(true);
                    }}
                  >
                    {t('projects.newItem.createAnother')}
                    <KeyCaps caps={anotherKeys} />
                  </WorkButton>
                  <ActionButton
                    type="submit"
                    phone="touch"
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
