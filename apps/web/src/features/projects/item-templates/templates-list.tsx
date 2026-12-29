/** The Templates window's list (D-516): each template with what may be done to it, its place moved by its menu or by Alt and an arrow. */
import { useState } from 'react';
import type { ItemTemplateSummary, ProjectDetail, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { useWorkRights, type Place } from '../project-work';
import { TemplateRow } from './template-row';
import type { TemplateChanges } from './use-template-changes';

export const TemplatesList = ({
  project,
  templates,
  items,
  itemPlaces,
  changes,
  reading,
  onUse,
  onOpen,
  goHome,
}: {
  readonly project: ProjectDetail;
  readonly templates: readonly ItemTemplateSummary[];
  /** Every item of the project, for one to take a template's place. */
  readonly items: readonly SnapshotItem[];
  /** The same items in the plan's order, as their pickers list them. */
  readonly itemPlaces: readonly Place[];
  readonly changes: TemplateChanges;
  /** The one being read before it is opened. */
  readonly reading: string | null;
  readonly onUse: (templateId: string) => void;
  /** To be changed, or with an item to be replaced by it. */
  readonly onOpen: (template: ItemTemplateSummary, by: SnapshotItem | null) => void;
  /** Where the focus goes from a row that is deleted. */
  readonly goHome: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const rights = useWorkRights(project);
  const manages = rights.containers;
  const [asked, setAsked] = useState<ItemTemplateSummary | null>(null);
  const [said, setSaid] = useState('');
  const move = (template: ItemTemplateSummary, by: -1 | 1): void => {
    const from = templates.indexOf(template);
    const rest = templates.filter((each) => each !== template);
    const next = [...rest.slice(0, from + by), template, ...rest.slice(from + by)];
    setSaid(
      t('projects.itemTemplates.moved', {
        name: template.name,
        place: from + by + 1,
        count: templates.length,
      }),
    );
    void changes.reorder(next);
  };
  return (
    <>
      <ul
        role="list"
        className="m-0 mt-4 flex list-none flex-col border-t-hairline border-table-divider p-0"
      >
        {templates.map((template, at) => (
          <TemplateRow
            key={template.id}
            template={template}
            place={at + 1}
            count={templates.length}
            usable={rights.edit && (manages || !template.contains)}
            leadsOnly={rights.edit && !manages && template.contains}
            manages={manages}
            busy={reading === template.id}
            projectKey={project.key}
            itemPlaces={itemPlaces}
            onUse={() => {
              onUse(template.id);
            }}
            onEdit={() => {
              onOpen(template, null);
            }}
            onReplace={(itemId) => {
              const item = items.find(({ id }) => id === itemId);
              if (item !== undefined) onOpen(template, item);
            }}
            onMove={(by) => {
              move(template, by);
            }}
            onDelete={() => {
              setAsked(template);
            }}
          />
        ))}
      </ul>
      <VisuallyHidden role="status" aria-live="polite">
        {said}
      </VisuallyHidden>
      <WorkConfirmDialog
        open={asked !== null}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
        title={t('projects.itemTemplates.deleteTitle')}
        description={t('projects.itemTemplates.deleteBody', { name: asked?.name ?? '' })}
        confirmLabel={t('projects.itemTemplates.deleteConfirm')}
        confirmGlyph="trash"
        onConfirm={() => {
          if (asked === null) return;
          // Its row goes, and the focus with it.
          void changes.remove(asked).then((gone) => {
            if (gone) goHome();
          });
        }}
      />
    </>
  );
};
