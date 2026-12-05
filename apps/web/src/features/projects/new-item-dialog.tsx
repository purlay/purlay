/**
 * New item outside a project (addendum Q6): a small dialog over the Overview — Title, Project (No project to begin with), Type,
 * then Create; ⌘/Ctrl Enter creates and keeps it open for the next one. The item made is said with Open, and where it went (No
 * project by name), and the person stays where they were. In a project its work goes into the current stage, as C on the
 * project's screen puts it. A title closed unmade (Escape, Cancel, a click outside) is back, with its project and type, when the
 * dialog opens again (r5 R7).
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { itemKeyOf, type CreateWorkItemRequest, type ProjectDetail } from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { openerOf } from '../../ui/dialog';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useCreateItem, useNewTitle } from './item-change';
import { useProjectOverview } from './overview-query';
import { ActionButton, createLabels } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { InWorkDialog, WorkButton } from './parts/work-button';
import { workDialogOverlayClasses } from './parts/work-dialog';
import { FieldError, compactFieldClasses } from './parts/work-field';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel } from './parts/work-menu';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { projectSnapshotKey } from './project-store';
import { currentStageOf, typesToAdd, useProject, useWorkRights } from './project-work';
import { useProjectsApi } from './projects-api';
import { titleProblem } from './work-item-text';

/** No project chosen: the item is made in no project, with no type, as No project's add line makes it. */
const NO_PROJECT = '';

/** What the dialog held when it closed with a title not made. */
interface Draft {
  readonly title: string;
  readonly projectId: string;
  readonly typeId: string | null;
}

/**
 * Drafts by person and workspace, for the page's life: no free text is written to the browser's storage, and whoever signs in
 * next in this tab finds none of another's.
 */
const drafts = new Map<string, Draft>();

/** A field drawn as a select: the chosen value with its glyph and a chevron, opening its menu. */
const SelectButton = ({
  glyph,
  children,
  ...rest
}: React.ComponentPropsWithoutRef<'button'> & {
  readonly glyph: 'tray' | 'projects' | 'task' | 'flag';
}): React.JSX.Element => (
  <button
    {...rest}
    type="button"
    className={cn(compactFieldClasses, 'flex items-center gap-2 text-left')}
  >
    <WorkGlyph name={glyph} size="sm" className="text-ink-tertiary" />
    <span className="min-w-0 flex-1 truncate">{children}</span>
    <WorkGlyph name="chevron" size="sm" className="text-ink-tertiary" />
  </button>
);

const NewItemDialog = ({ onClose }: { readonly onClose: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const titleId = useId();
  const reasonId = useId();
  const returnTo = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { user } = useSession();
  const draftKey = `${user.id}.${workspace.id}`;
  const [begun] = useState(() => drafts.get(draftKey));
  const title = useNewTitle(t, begun?.title);
  const { create } = useCreateItem(title);
  const rows = useProjectOverview().data?.rows ?? [];
  const [projectId, setProjectId] = useState(begun?.projectId ?? NO_PROJECT);
  const projectRead = useProject(projectId);
  const project = projectRead.data;
  const cycle = useActionCycle();
  const made = useRef(false);
  const rights = useWorkRights(project);
  const types = project === undefined ? [] : typesToAdd(project, rights);
  const [chosenType, setChosenType] = useState<string | null>(begun?.typeId ?? null);
  // A project's first type of work unless another was chosen; No project has none.
  const type =
    types.find((each) => each.id === chosenType) ??
    types.find((each) => !each.contains) ??
    types[0];
  const projectName =
    projectId === NO_PROJECT
      ? t('projects.none.title')
      : (rows.find((row) => row.projectId === projectId)?.name ?? project?.name ?? '');
  // A project's types are read once it is chosen: Create waits for them.
  const ready = projectId === NO_PROJECT || type !== undefined;

  /** Where its work goes in a project: the current stage, read from the project's items as the screen reads them. */
  const placeIn = async (chosen: ProjectDetail): Promise<string | undefined> => {
    if (type === undefined || type.contains) return undefined;
    const snapshot = await client.query({
      queryKey: projectSnapshotKey(workspace.id, chosen.id),
      queryFn: ({ signal }) => api.projectSnapshot(workspace.id, chosen.id, signal),
    });
    return currentStageOf(chosen, snapshot.items)?.id;
  };

  /** Closed by the person: a title begun is kept with its choices; an empty one forgets them. */
  const dismiss = (): void => {
    // Made, and only waiting for Created to be read: nothing is left to keep as a draft.
    if (made.current) {
      onClose();
      return;
    }
    if (title.title.trim() === '') drafts.delete(draftKey);
    else drafts.set(draftKey, { title: title.title, projectId, typeId: chosenType });
    onClose();
  };

  /**
   * Makes the item: where its work goes in a project is read first, then it is sent. Settles when the server has answered, made
   * or refused (each said in a toast as before), for Create to show.
   */
  const make = async (keepOpen: boolean): Promise<void> => {
    const chosen = projectId === NO_PROJECT ? undefined : project;
    let parentId: string | undefined;
    if (chosen !== undefined) {
      try {
        parentId = await placeIn(chosen);
      } catch (failure: unknown) {
        show({
          tone: 'error',
          message: `${t('projects.items.new.failed')} ${describe(failure)}`,
          ...requestDetail(t, failure),
        });
        throw failure;
      }
    }
    await new Promise<void>((resolve, reject) => {
      // Set inside `create` as it sends: an object, as the type checker cannot see a callback write a plain local.
      const sent = { asked: false };
      create(
        (title): CreateWorkItemRequest => {
          sent.asked = true;
          return chosen === undefined || type === undefined
            ? { title }
            : {
                title,
                projectId: chosen.id,
                typeId: type.id,
                ...(parentId === undefined ? {} : { parentId }),
              };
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
            await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
            show({
              glyph: 'check',
              message:
                chosen === undefined
                  ? t('projects.newItem.addedNoProject', { title: item.title })
                  : item.number === null
                    ? t('projects.work.addedTitled', { title: item.title })
                    : t('projects.work.added', { key: itemKeyOf(chosen.key, item.number) }),
              actionLabel: t('projects.newProject.open'),
              onAction: (): void => {
                navigate(href('workItem', { slug: workspace.slug, itemId: item.id }));
              },
            });
          },
        },
      );
      // The title was emptied while the project's stage was read: its reason is said under the field and nothing was sent.
      if (!sent.asked) reject(new Error('no title'));
    });
    if (keepOpen) input.current?.focus();
  };

  const submit = (keepOpen: boolean): void => {
    if (!ready) return;
    // A title that may not be sent is said under the field, and nothing is asked of the server.
    if (titleProblem(title.title) !== null) {
      title.take();
      return;
    }
    // A second Create while the first is on its way is ignored: it would make the item twice.
    cycle.press(() => make(keepOpen), keepOpen ? undefined : onClose);
  };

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
              onOpenAutoFocus={() => {
                returnTo.current = openerOf(document.activeElement);
              }}
              onCloseAutoFocus={(event) => {
                const opener = returnTo.current;
                if (opener?.isConnected !== true) return;
                event.preventDefault();
                opener.focus();
              }}
              className="flex w-full max-w-dialog-small flex-col gap-3-5 rounded-2xl bg-table-surface px-5 pt-4-5 pb-4 text-ink shadow-float-edge outline-none animate-work-dialog-in max-phone:max-w-none max-phone:rounded-b-none"
            >
              <form
                className="contents"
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
                <label className="flex flex-col gap-1-5">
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
                    className={compactFieldClasses}
                  />
                  {title.reason === null ? null : (
                    <FieldError id={reasonId}>{title.reason}</FieldError>
                  )}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex min-w-0 flex-col gap-1-5">
                    <span className="text-fine-loose font-medium text-ink-secondary">
                      {t('projects.newItem.project')}
                    </span>
                    <WorkMenu
                      align="start"
                      label={t('projects.newItem.project')}
                      trigger={
                        <SelectButton
                          glyph={projectId === NO_PROJECT ? 'tray' : 'projects'}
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
                            setProjectId(row.projectId);
                            setChosenType(null);
                          }}
                        >
                          {row.name}
                        </WorkMenuChoice>
                      ))}
                    </WorkMenu>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1-5">
                    <span className="text-fine-loose font-medium text-ink-secondary">
                      {t('projects.newItem.type')}
                    </span>
                    <WorkMenu
                      align="start"
                      label={t('projects.newItem.type')}
                      trigger={
                        <SelectButton
                          glyph={type?.contains === true ? 'flag' : 'task'}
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
                                name={each.contains ? 'flag' : 'task'}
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
                  </div>
                </div>
                {projectRead.isError ? (
                  <FieldError>{t('projects.newItem.projectFailed')}</FieldError>
                ) : null}
                <div className="flex items-center justify-end gap-2">
                  <span className="mr-auto inline-flex items-center gap-1-5 text-fine-loose text-ink-tertiary max-phone:hidden">
                    {formatShortcut('Mod+Enter', currentPlatformIsMac()).map((cap) => (
                      <kbd
                        key={cap}
                        className="inline-grid h-4-5 min-w-4-5 place-items-center rounded-check bg-surface-well px-1 font-sans text-door text-ink-tertiary"
                      >
                        {cap}
                      </kbd>
                    ))}
                    {t('projects.newItem.keepOpen')}
                  </span>
                  <RadixDialog.Close asChild>
                    <WorkButton tier="ghost">{t('common.cancel')}</WorkButton>
                  </RadixDialog.Close>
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
