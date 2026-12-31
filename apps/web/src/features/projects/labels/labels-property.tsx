/** The item panel's Labels row (D-528). */
import { itemKeyOf, labelsWorn } from '@purlay/types';
import { Fragment } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useWorkspace } from '../../shell/workspace';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { Prop, propButtonClasses, usePropEditor } from '../item-fields';
import type { Asked, PropertyOf } from '../item-properties';
import { FIELD_KEYS } from '../keys';
import { LabelMark } from '../parts/label-chip';
import { useAsked } from '../parts/use-asked';
import { useSaveField } from '../use-save-field';
import { ItemLabelPicker } from './item-label-picker';

/** The labels the item wears, each its dot and name, in its order (D-528): chosen in the picker its List cell opens. */
export const LabelsProperty = ({
  work,
  item,
  canEdit,
  edits,
  asked,
}: PropertyOf & Asked): React.JSX.Element => {
  const { t } = useI18n();
  const saveField = useSaveField({ work, item, edits });
  const { workspace } = useWorkspace();
  const keys = useSingleKeys();
  const { editing, open, close, button } = usePropEditor();
  const begin = (): void => {
    edits.begin('labelRefs');
    open();
  };
  useAsked(asked, canEdit && !work.noProject, begin);
  const worn = labelsWorn(item, work.labels);
  const name = t('projects.list.column.labels');
  const shown =
    worn.length === 0 ? (
      <span className="text-ink-tertiary">{t('projects.list.noLabels')}</span>
    ) : (
      <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
        {/* The space is not drawn, the marks being flex items: it keeps their words apart in what the button shows. */}
        {worn.map((label, index) => (
          <Fragment key={label.id}>
            {index > 0 ? ' ' : null}
            <LabelMark label={label} />
          </Fragment>
        ))}
      </span>
    );
  return (
    <Prop glyph="tag" label={name}>
      {/* A project's labels are its own: an item in no project wears none, and its row says so, as Stage's does. */}
      {canEdit && !work.noProject ? (
        // The pull-left is the wrapper's, as a field's value has it (`fields/item-fields-section.tsx`).
        <span className="relative -ml-2 flex min-w-0">
          <button
            ref={button}
            type="button"
            aria-label={`${name}: ${worn.map((label) => label.name).join(', ') || t('projects.list.noLabels')}`}
            {...(editing ? { 'data-state': 'open' } : {})}
            data-labels=""
            aria-keyshortcuts={keys.shown(FIELD_KEYS.labels)}
            onClick={begin}
            className={cn(propButtonClasses, 'ml-0 max-w-full')}
          >
            {shown}
          </button>
          {editing ? (
            <ItemLabelPicker
              item={item}
              itemKey={itemKeyOf(work.project.key, item.number)}
              work={work}
              workspaceId={workspace.id}
              trigger={<span aria-hidden="true" className="pointer-events-none absolute inset-0" />}
              onChoose={(labelIds) => {
                saveField({ column: 'labels', labelIds });
              }}
              onEnd={() => {
                close();
                edits.end('labelRefs');
              }}
            />
          ) : null}
        </span>
      ) : (
        shown
      )}
      {edits.changedBy('labelRefs')}
    </Prop>
  );
};
