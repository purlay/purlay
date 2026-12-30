/**
 * The dialogs over a project's screen: Finish anyway, New item, Repeat and Edit project. Drawn among the page's overlays, outside what
 * scrolls, with what is open kept by the screen.
 */
import { lazy, Suspense, useMemo, useState } from 'react';
import { itemKeyOf, type ProjectDetail } from '@purlay/types';
import { FinishAnywayDialog } from './finish-anyway-dialog';
import type { TemplateDialogs } from './item-templates/use-template-dialogs';
import { NO_ITEMS } from './project-source';
import { knownPeople } from './projects-api';
import type { ProjectItems } from './item-templates/template-facts';
import type { NewItems } from './use-new-items';
import type { OpenWork } from './use-project-work';
import type { ScreenWork } from './use-screen-work';
import type { BlockedRefusal, WorkActions } from './views/project-views';

const EditProjectDialog = lazy(() => import('./edit-project-dialog'));
const TemplatesDialog = lazy(() => import('./item-templates/templates-dialog'));
const SaveTemplateDialog = lazy(() => import('./item-templates/save-template-dialog'));
const RepeatDialog = lazy(() => import('./item-repeats/repeat-dialog'));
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
  readonly finishAnyway: WorkActions['finishAnyway'];
  readonly closeFinishAnyway: () => void;
  readonly edit: () => void;
  readonly closeEdit: () => void;
  readonly repeat: (itemId: string) => void;
  readonly closeRepeat: () => void;
}

/** Which of them are open, and what opens and closes each: the same functions at every drawing. */
export const useOpenDialogs = (): OpenDialogs => {
  const [refused, setRefused] = useState<RefusedFinish | null>(null);
  const [editing, setEditing] = useState(false);
  const [repeatingId, setRepeatingId] = useState<string | null>(null);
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
    }),
    [],
  );
  return { refused, editing, repeatingId, ...ways };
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

const SaveTemplate = ({
  itemId,
  work,
  templates,
}: {
  readonly itemId: string;
  readonly work: OpenWork;
  readonly templates: TemplateDialogs;
}): React.JSX.Element | null => {
  const item = work.allItems.find((each) => each.id === itemId);
  if (item === undefined) return null;
  return (
    <Suspense fallback={null}>
      <SaveTemplateDialog
        projectId={work.project.id}
        item={item}
        has={{ items: work.allItems, labels: work.labels, fields: work.fields }}
        onClose={templates.close}
        onOpenTemplates={templates.list}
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
  const item = work.allItems.find((each) => each.id === itemId);
  if (item === undefined) return null;
  return (
    <Suspense fallback={null}>
      <RepeatDialog
        project={work.project}
        item={item}
        has={{ items: work.allItems, labels: work.labels, fields: work.fields }}
        people={knownPeople(work.members, work.project.people) ?? []}
        onClose={onClose}
      />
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
          has={
            work === null
              ? NOTHING_YET
              : { items: work.allItems, labels: work.labels, fields: work.fields }
          }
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
    {dialogs.editing && (
      <Suspense fallback={null}>
        <EditProjectDialog project={project} onClose={dialogs.closeEdit} />
      </Suspense>
    )}
  </>
);
