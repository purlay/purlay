/** The item a template makes (D-516), in New item's own fields: its due day is counted from the day the template is used. */
import { useId, useMemo } from 'react';
import { ITEM_TEMPLATE_DAYS_MAX, WORK_ITEM_BODY_MAX, type ProjectDetail } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { DescriptionEditor } from '../description-editor';
import {
  AssigneeField,
  PickerField,
  PriorityPicker,
  StatusPicker,
  TypePicker,
} from '../parts/item-pickers';
import { FieldError, compactFieldClasses } from '../parts/work-field';
import { knownPeople } from '../projects-api';
import { bodyProblem, characters } from '../work-item-text';
import type { EditedTemplate } from './use-edited-template';

const ONLY_DIGITS = /^\d*$/;

/** One of its days, as days after the day it is used; emptied, it has none. */
const DayAfter = ({
  label,
  days,
  saidId,
  onChange,
}: {
  readonly label: string;
  readonly days: number | null;
  /** What is said of it, where it may not be saved. */
  readonly saidId: string | null;
  readonly onChange: (days: number | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-2 text-control text-ink-secondary">
      <span className="w-20 shrink-0">
        <input
          value={days ?? ''}
          inputMode="numeric"
          autoComplete="off"
          placeholder="–"
          aria-label={`${label}: ${t('projects.itemTemplates.daysAfter')}`}
          {...(saidId === null ? {} : { 'aria-invalid': true, 'aria-describedby': saidId })}
          onChange={({ target: { value } }) => {
            if (ONLY_DIGITS.test(value))
              onChange(value === '' ? null : Math.min(Number(value), ITEM_TEMPLATE_DAYS_MAX));
          }}
          className={cn(compactFieldClasses, 'tabular-nums max-narrow:h-touch')}
        />
      </span>
      {t(days === null ? 'projects.itemTemplates.dueNone' : 'projects.itemTemplates.daysAfter')}
    </span>
  );
};

/** When it starts and is due. A start is seldom kept; where one is, a due day before it could be mended nowhere else. */
const TemplateDays = ({
  edited: { saved, begun, daysSaid },
}: {
  readonly edited: EditedTemplate;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const { values, change } = begun;
  const daysSaidId = daysSaid === null ? null : id;
  return (
    <>
      {saved.startAfter === null && values.startAfter === null ? null : (
        <PickerField label={t('projects.panel.start')} wide>
          <DayAfter
            label={t('projects.panel.start')}
            days={values.startAfter}
            saidId={daysSaidId}
            onChange={(startAfter) => {
              change({ startAfter });
            }}
          />
        </PickerField>
      )}
      <PickerField label={t('projects.itemTemplates.dueAfter')} wide>
        <DayAfter
          label={t('projects.itemTemplates.dueAfter')}
          days={values.dueAfter}
          saidId={daysSaidId}
          onChange={(dueAfter) => {
            change({ dueAfter });
          }}
        />
      </PickerField>
      {daysSaidId === null ? null : (
        <div className="col-span-full">
          <FieldError id={daysSaidId}>{daysSaid}</FieldError>
        </div>
      )}
    </>
  );
};

export const TemplateItemFields = ({
  project,
  contains,
  edited,
  onEscape,
}: {
  readonly project: ProjectDetail;
  /** Whether the template's item holds others: its type is one of the same kind. */
  readonly contains: boolean;
  readonly edited: EditedTemplate;
  readonly onEscape: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const ids = useId();
  const { drawing, saved, begun, titleSaid } = edited;
  const { values, change } = begun;
  const { description } = values;
  const titleReason = titleSaid(values.title);
  const changed = begun.changes.description !== undefined;
  const { text, format } = saved.description;
  // What the editor writes is told apart from what is saved.
  const source = useMemo(() => ({ text, format }), [text, format]);
  const tooLong = bodyProblem(description.text) === 'tooLong';
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data ?? [];
  const people = knownPeople(members, project.people) ?? [];
  const types = project.types.filter((type) => type.contains === contains);
  const open = project.statuses.filter(({ category }) => category === 'open');
  const status = open.find(({ id }) => id === values.statusId) ?? open[0];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        <label
          htmlFor={`${ids}-title`}
          className="mb-2 text-fine-loose font-medium text-ink-secondary"
        >
          {t('projects.newItem.title')}
        </label>
        <input
          id={`${ids}-title`}
          value={values.title}
          autoComplete="off"
          {...(titleReason === null
            ? {}
            : { 'aria-invalid': true, 'aria-describedby': `${ids}-title-said` })}
          onChange={(event) => {
            change({ title: event.target.value });
          }}
          className={cn(compactFieldClasses, 'max-narrow:h-touch')}
        />
        {titleReason === null ? null : (
          <FieldError id={`${ids}-title-said`}>{titleReason}</FieldError>
        )}
      </div>
      <div className="flex flex-col">
        <DescriptionEditor
          heading={
            <span className="text-fine-loose font-medium text-ink-secondary">
              {t('projects.panel.description')}
            </span>
          }
          key={drawing}
          source={source}
          draft={changed ? description : null}
          maxLength={WORK_ITEM_BODY_MAX}
          label={t('projects.panel.description')}
          placeholder={t('projects.panel.description.placeholder')}
          invalid={tooLong}
          describedBy={tooLong ? `${ids}-body-said` : undefined}
          onChange={(written) => {
            // In the format it was written in: a plain text the editor cannot hold stays plain.
            change({ description: written ?? saved.description });
          }}
          onLeave={() => undefined}
          onEscape={onEscape}
          framed
        />
        {tooLong ? (
          <FieldError id={`${ids}-body-said`}>
            {t('projects.items.body.tooLong', {
              max: WORK_ITEM_BODY_MAX,
              count: characters(description.text),
            })}
          </FieldError>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3-5 max-phone:grid-cols-1">
        <PickerField label={t('projects.newItem.type')}>
          <TypePicker
            types={types}
            type={types.find(({ id }) => id === values.typeId)}
            onChoose={(typeId) => {
              change({ typeId });
            }}
          />
        </PickerField>
        {status === undefined ? null : (
          <PickerField label={t('projects.panel.status')}>
            <StatusPicker
              statuses={open}
              status={status}
              onChoose={({ id }) => {
                change({ statusId: id });
              }}
            />
          </PickerField>
        )}
        <PickerField label={t('projects.panel.assignee')}>
          <AssigneeField
            members={members}
            meId={user.id}
            leadId={project.leadId}
            people={people}
            assigneeId={values.assigneeId}
            onChoose={(assigneeId) => {
              change({ assigneeId });
            }}
          />
        </PickerField>
        <PickerField label={t('projects.panel.priority')}>
          <PriorityPicker
            priority={values.priority}
            onChoose={(priority) => {
              change({ priority });
            }}
          />
        </PickerField>
        <TemplateDays edited={edited} />
      </div>
    </div>
  );
};
