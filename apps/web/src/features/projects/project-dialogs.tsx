/**
 * The dialogs over a project's screen: Finish anyway, New item, Repeat, Repeating items, Remind me and Edit project. Drawn among the
 * page's overlays, outside what scrolls, with what is open kept by the screen.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { itemKeyOf, type ProjectDetail } from '@purlay/types';
import { FinishAnywayDialog } from './finish-anyway-dialog';
import type { TemplateDialogs } from './item-templates/use-template-dialogs';
import { remindedItem } from './item-reminders/reminder-words';
import { NO_ITEMS } from './project-source';
import { knownPeople, useCanEditProjects } from './projects-api';
import type { ProjectItems } from './item-templates/template-facts';
import type { NewItems } from './use-new-items';
import type { OpenWork } from './use-project-work';
import type { ScreenWork } from './use-screen-work';
import type { BlockedRefusal, WorkActions } from './views/project-views';

const EditProjectDialog = lazy(() => import('./edit-project-dialog'));
const TemplatesDialog = lazy(() => import('./item-templates/templates-dialog'));
const SaveTemplateDialog = lazy(() => import('./item-templates/save-template-dialog'));
const RepeatDialog = lazy(() => import('./item-repeats/repeat-dialog'));
const RepeatsDialog = lazy(() => import('./item-repeats/repeats-dialog'));
const RemindDialog = lazy(() => import('./item-reminders/remind-dialog'));
const NewItemDialog = lazy(() => import('./new-item-dialog'));

/** While the project's items are still read. */
const NOTHING_YET: ProjectItems = { items: NO_ITEMS, labels: [], fields: [] };

/** The item whose refused finish Finish anyway is open for (G2 design §3.4). */
interface RefusedFinish {
  readonly itemId: string;
  readonly refusal: BlockedRefusal;
}

export interface OpenDialogs {
  readonly refused: RefusedFinish | null;
  readonly editing: boolean;
  /** The item whose repeat is open (D-521). */
  readonly repeatingId: string | null;
  /** The project's repeats are open, all in one window. */
  readonly repeatsListed: boolean;
  /** The item whose reminders are open (D-522). */
  readonly remindingId: string | null;
  readonly finishAnyway: WorkActions['finishAnyway'];
  readonly closeFinishAnyway: () => void;
  readonly edit: () => void;
  readonly closeEdit: () => void;
  readonly repeat: (itemId: string) => void;
  readonly closeRepeat: () => void;
  readonly listRepeats: () => void;
  readonly closeRepeats: () => void;
  readonly remind: (itemId: string) => void;
  readonly closeRemind: () => void;
}

/** Which of them are open, and what opens and closes each: the same functions at every drawing. */
export const useOpenDialogs = (): OpenDialogs => {
  const [refused, setRefused] = useState<RefusedFinish | null>(null);
  const [editing, setEditing] = useState(false);
  const [repeatingId, setRepeatingId] = useState<string | null>(null);
  const [repeatsListed, setRepeatsListed] = useState(false);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const ways = useMemo(
    () => ({
      finishAnyway: (itemId: string, refusal: BlockedRefusal): void => {
        setRefused({ itemId, refusal });
      },
      closeFinishAnyway: (): void => {
        setRefused(null);
      },
      edit: (): void => {
        setEditing(true);
      },
      closeEdit: (): void => {
        setEditing(false);
      },
      repeat: (itemId: string): void => {
        setRepeatingId(itemId);
      },
      closeRepeat: (): void => {
        setRepeatingId(null);
      },
      listRepeats: (): void => {
        setRepeatsListed(true);
      },
      closeRepeats: (): void => {
        setRepeatsListed(false);
      },
      remind: (itemId: string): void => {
        setRemindingId(itemId);
      },
      closeRemind: (): void => {
        setRemindingId(null);
      },
    }),
    [],
  );
  return { refused, editing, repeatingId, repeatsListed, remindingId, ...ways };
};

const FinishAnyway = ({
  refused: { itemId, refusal },
  work,
  actions,
  onClose,
}: {
  readonly refused: RefusedFinish;
  readonly work: OpenWork;
  readonly actions: WorkActions;
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  const item = work.allItems.find((each) => each.id === itemId);
  if (item === undefined) return null;
  return (
    <FinishAnywayDialog
      item={item}
      itemKey={itemKeyOf(work.project.key, item.number)}
      refusal={refusal}
      changes={work.changes}
      onDone={() => {
        actions.dismissNote(item.id);
      }}
      onClose={onClose}
      returnFocus={() => {
        actions.focusItem.current?.(item.id);
      }}
    />
  );
};

/** The item a window is of. Gone from the project the window is closed, so it does not open by itself as the item comes back. */
const useOpenItem = (
  work: OpenWork,
  itemId: string,
  close: () => void,
): OpenWork['allItems'][number] | undefined => {
  const item = work.allItems.find((each) => each.id === itemId);
  const gone = item === undefined;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  return item;
};

const SaveTemplate = ({
  itemId,
  work,
  templates,
}: {
  readonly itemId: string;
  readonly work: OpenWork;
  readonly templates: TemplateDialogs;
}): React.JSX.Element | null => {
  const item = useOpenItem(work, itemId, templates.close);
  if (item === undefined) return null;
  return (
    <Suspense fallback={null}>
      <SaveTemplateDialog
        projectId={work.project.id}
        item={item}
        has={itemsOf(work)}
        onClose={templates.close}
        onOpenTemplates={templates.list}
      />
    </Suspense>
  );
};

/** The items of the project as its windows name what they hold. */
const itemsOf = (work: OpenWork | null): ProjectItems =>
  work === null ? NOTHING_YET : { items: work.allItems, labels: work.labels, fields: work.fields };

const Repeats = ({
  work,
  onClose,
}: {
  readonly work: OpenWork;
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  // A member made a guest while it stood open: no guest is shown repeats.
  if (!useCanEditProjects()) return null;
  return (
    <Suspense fallback={null}>
      <RepeatsDialog
        project={work.project}
        has={itemsOf(work)}
        people={knownPeople(work.members, work.project.people) ?? []}
        onClose={onClose}
      />
    </Suspense>
  );
};

const Repeat = ({
  itemId,
  work,
  onClose,
}: {
  readonly itemId: string;
  readonly work: OpenWork;
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  const item = useOpenItem(work, itemId, onClose);
  if (item === undefined) return null;
  return (
    <Suspense fallback={null}>
      <RepeatDialog
        project={work.project}
        item={item}
        has={itemsOf(work)}
        people={knownPeople(work.members, work.project.people) ?? []}
        onClose={onClose}
      />
    </Suspense>
  );
};

const Remind = ({
  itemId,
  work,
  onClose,
}: {
  readonly itemId: string;
  readonly work: OpenWork;
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  const item = useOpenItem(work, itemId, onClose);
  if (item === undefined) return null;
  return (
    <Suspense fallback={null}>
      <RemindDialog item={remindedItem(item, work.project)} onClose={onClose} />
    </Suspense>
  );
};

export const ProjectDialogs = ({
  project,
  screen: { noProject, work },
  dialogs,
  newItem,
  templates,
  actions,
}: {
  readonly project: ProjectDetail;
  readonly screen: Pick<ScreenWork, 'noProject' | 'work'>;
  readonly dialogs: OpenDialogs;
  readonly newItem: NewItems['dialog'];
  readonly templates: TemplateDialogs;
  readonly actions: WorkActions;
}): React.JSX.Element => (
  <>
    {dialogs.refused !== null && work !== null && (
      <FinishAnyway
        refused={dialogs.refused}
        work={work}
        actions={actions}
        onClose={dialogs.closeFinishAnyway}
      />
    )}
    {newItem.typeId !== null && (
      <Suspense fallback={null}>
        <NewItemDialog
          projectId={noProject ? '' : project.id}
          typeId={newItem.typeId}
          {...(newItem.templateId === null ? {} : { templateId: newItem.templateId })}
          onClose={newItem.close}
        />
      </Suspense>
    )}
    {templates.listed && (
      <Suspense fallback={null}>
        <TemplatesDialog
          project={project}
          has={itemsOf(work)}
          onUse={(templateId) => {
            templates.close();
            newItem.openFrom(templateId);
          }}
          onFromItem={templates.save}
          onClose={templates.close}
        />
      </Suspense>
    )}
    {templates.savingId !== null && work !== null && (
      <SaveTemplate itemId={templates.savingId} work={work} templates={templates} />
    )}
    {dialogs.repeatingId !== null && work !== null && (
      <Repeat itemId={dialogs.repeatingId} work={work} onClose={dialogs.closeRepeat} />
    )}
    {dialogs.repeatsListed && work !== null && (
      <Repeats work={work} onClose={dialogs.closeRepeats} />
    )}
    {dialogs.remindingId !== null && work !== null && (
      <Remind itemId={dialogs.remindingId} work={work} onClose={dialogs.closeRemind} />
    )}
    {dialogs.editing && (
      <Suspense fallback={null}>
        <EditProjectDialog project={project} onClose={dialogs.closeEdit} />
      </Suspense>
    )}
  </>
);
