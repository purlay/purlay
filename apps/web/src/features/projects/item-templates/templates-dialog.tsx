/**
 * The project's item templates (D-516), opened from its menu: every member uses one from here; its lead, an owner or an admin
 * makes, changes, orders and deletes them. One being changed takes the list's place in the same window.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ITEM_TEMPLATES_PER_PROJECT_MAX,
  type ItemTemplate,
  type ItemTemplateSummary,
  type ProjectDetail,
} from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { PlacePicker } from '../parts/place-picker';
import { WorkButton } from '../parts/work-button';
import { WorkDialogFrame, WorkDialogParts } from '../parts/work-dialog';
import { WorkError, WorkState } from '../parts/work-states';
import { placesInPlanOrder, useWorkRights } from '../project-work';
import { useItemTemplates } from './item-templates-query';
import { ReplaceTemplateDialog } from './replace-template-dialog';
import { TemplateEdit } from './template-edit';
import type { ProjectItems } from './template-facts';
import { TemplatesList } from './templates-list';
import { TemplatesSkeleton } from './templates-skeleton';
import { useTemplateChanges } from './use-template-changes';
import { useTemplateOpening } from './use-template-opening';

const NO_TEMPLATES: readonly ItemTemplateSummary[] = [];

/** What stands in the list's place where there is none: read, not read, or empty, each with what can be done about it. */
const NoList = ({
  read,
  manages,
  archived,
  hasItems,
  fromItem,
}: {
  readonly read: ReturnType<typeof useItemTemplates>;
  readonly manages: boolean;
  readonly archived: boolean;
  readonly hasItems: boolean;
  readonly fromItem: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  if (read.isError)
    return (
      <WorkError
        as="h3"
        className="py-6"
        retryPhone="touch"
        title={t('projects.itemTemplates.failed')}
        body={describe(read.error)}
        failure={read.error}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void read.refetch();
        }}
      />
    );
  if (read.data === undefined) return <TemplatesSkeleton />;
  const words = !manages ? 'noneMember' : hasItems ? 'noneManager' : 'noneYetToKeep';
  const body = archived
    ? 'projects.work.refused.archived'
    : (`projects.itemTemplates.${words}` as const);
  return (
    <WorkState
      as="h3"
      glyph="template"
      className="py-6"
      title={t('projects.itemTemplates.none')}
      body={t(body)}
      {...(manages && hasItems ? { actions: fromItem } : {})}
    />
  );
};

/** The window's name, focused where the list gives way to one of its templates; the list comes back to that one's row. */
const useNameFocused = (editingId: string | null): React.RefObject<HTMLHeadingElement | null> => {
  const title = useRef<HTMLHeadingElement>(null);
  // One view gives way to the other: the focus goes to the window's name, which says which it is now.
  const shown = useRef(editingId);
  useEffect(() => {
    const left = shown.current;
    if (left === editingId) return;
    shown.current = editingId;
    const row =
      left === null
        ? undefined
        : title.current
            ?.closest('[role="dialog"]')
            ?.querySelectorAll<HTMLElement>(`[data-template="${left}"] button`);
    ([...(row ?? [])].at(-1) ?? title.current)?.focus();
  }, [editingId]);
  return title;
};

const TemplatesDialog = ({
  project,
  has,
  onUse,
  onFromItem,
  onClose,
}: {
  readonly project: ProjectDetail;
  /** Every item of the project, for a template to be made from, with its labels and fields. */
  readonly has: ProjectItems;
  readonly onUse: (templateId: string) => void;
  readonly onFromItem: (itemId: string) => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const rights = useWorkRights(project);
  const manages = rights.containers;
  const archived = project.archivedAt !== null;
  const read = useItemTemplates(project.id, true);
  const changes = useTemplateChanges(project.id);
  const templates = read.data?.templates ?? NO_TEMPLATES;
  const full = templates.length >= ITEM_TEMPLATES_PER_PROJECT_MAX;
  const [edited, setEdited] = useState<ItemTemplate | null>(null);
  const { reading, replacing, open, notReplaced } = useTemplateOpening(project.id, setEdited);
  const editingId = edited?.id ?? null;
  const title = useNameFocused(editingId);
  // Every item sorted into the plan's order: once for the items as they are, not at each drawing.
  const itemPlaces = useMemo(
    () => placesInPlanOrder(project, has.items, has.items),
    [project, has.items],
  );

  const others = templates.filter(({ id }) => id !== editingId);
  const fromItem = (
    <PlacePicker
      label={t('projects.itemTemplates.pickItem')}
      projectKey={project.key}
      places={itemPlaces}
      outLabel={null}
      value={null}
      onChange={(itemId) => {
        if (itemId !== null) onFromItem(itemId);
      }}
      trigger={
        <WorkButton tier="secondary" height="primary" phone="touch" glyph="plus" disabled={full}>
          {t('projects.itemTemplates.fromItem')}
        </WorkButton>
      }
    />
  );
  const note =
    read.data === undefined || templates.length === 0
      ? null
      : !manages
        ? t(archived ? 'projects.work.refused.archived' : 'projects.itemTemplates.whoChanges')
        : full
          ? t('projects.itemTemplates.full', { max: ITEM_TEMPLATES_PER_PROJECT_MAX })
          : null;
  const listFoot =
    manages && templates.length > 0 ? (
      fromItem
    ) : (
      <WorkButton height="primary" phone="touch" onClick={onClose}>
        {t('common.close')}
      </WorkButton>
    );
  return (
    <>
      {/* The same window, so nothing of it moves and closing gives the focus back to what opened it. */}
      <WorkDialogFrame narrow onClose={onClose} closeLabel={t('common.close')}>
        {edited !== null ? (
          <TemplateEdit
            key={edited.id}
            project={project}
            template={edited}
            others={others}
            changes={changes}
            titleRef={title}
            onBack={() => {
              setEdited(null);
            }}
            onClose={onClose}
          />
        ) : (
          <WorkDialogParts
            pinnedFooter="always"
            titleRef={title}
            title={t('projects.itemTemplates.title')}
            // What new items start from is said over the templates there are.
            description={templates.length === 0 ? '' : t('projects.itemTemplates.about')}
            note={note}
            footer={listFoot}
          >
            {templates.length === 0 ? (
              <NoList
                read={read}
                manages={manages}
                archived={archived}
                hasItems={has.items.length > 0}
                fromItem={fromItem}
              />
            ) : (
              <TemplatesList
                project={project}
                templates={templates}
                items={has.items}
                itemPlaces={itemPlaces}
                changes={changes}
                reading={reading}
                onUse={onUse}
                onOpen={(template, by) => {
                  void open(template, by);
                }}
                goHome={() => {
                  title.current?.focus();
                }}
              />
            )}
          </WorkDialogParts>
        )}
      </WorkDialogFrame>
      {replacing === null ? null : (
        <ReplaceTemplateDialog
          projectKey={project.key}
          template={replacing.template}
          item={replacing.by}
          described={replacing.described}
          madeAt={replacing.madeAt}
          has={has}
          told={project.people}
          changes={changes}
          onClose={notReplaced}
        />
      )}
    </>
  );
};

export default TemplatesDialog;
