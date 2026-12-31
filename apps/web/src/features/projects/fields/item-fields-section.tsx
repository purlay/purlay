/**
 * An item's values of its project's fields, in the item panel (D-457, the approved "Alanlar" section): each field a property row
 * of its kind's glyph and its name, its value beside it. Who may change the item sets a value from its row's quiet button, by the
 * editor its kind opens in the List (`field-editors.tsx`); a tick is ticked where it is. A guest, or anyone in an archived
 * project, reads. Every row says what an empty field lacks: "Boş", "Kimse", and an unticked box "Hayır" (the owner's ruling;
 * the List leaves it blank).
 *
 * A project with no fields shows nothing to a member; to who may manage the fields, an invitation after the description offers
 * one with "Alan ekle" (`ItemFieldsInvite`).
 */
import { useId } from 'react';
import {
  FIELDS_PER_PROJECT_MAX,
  type FieldValueInput,
  type ProjectField,
  type SnapshotItem,
  type User,
  type WorkspaceMember,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Prop, propButtonClasses, usePropEditor } from '../item-fields';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu } from '../parts/work-menu';
import { useWorkToast } from '../parts/work-toast';
import { OpenAddress, fieldValueOf, openAddressOf } from './field-cell';
import { FieldEditor } from './field-editors';
import { glyphOf } from './field-kinds';
import { useFieldManagement } from './field-management';
import { KindChoices } from './field-menus';
import { fieldColumnOf, noneOf, valueWords } from './field-text';
import { placeKey } from './field-values';

/** How many of a multi-select's choices the panel shows before "+n": it has the room the List's cell has not. */
const PANEL_CHOICES = 5;

export interface ItemFieldsSectionProps {
  readonly item: SnapshotItem;
  readonly itemKey: string;
  readonly fields: readonly ProjectField[];
  /** Whether this person changes the item here: a guest, or anyone in an archived project, reads. */
  readonly canEdit: boolean;
  readonly members: readonly WorkspaceMember[];
  readonly people: readonly User[];
  /** Who a person field's value is named from: `people`, and those its fields still name who have left; none while they load. */
  readonly valuePeople: readonly User[] | undefined;
  readonly me: string;
  readonly leadId: string | null;
  readonly today: string;
  /** A field's editor opened: the item as it is now is what the person's value is set against. */
  readonly onBegin: (field: ProjectField, place: number) => void;
  /** Its editor closed, after any value. */
  readonly onEnd: (field: ProjectField, place: number) => void;
  /** A value that differs from the item's, as the API takes it; `null` clears the field. */
  readonly onChange: (field: ProjectField, value: FieldValueInput) => void;
  /** What stands after a field's value: "Changed by …" where another person changed it. */
  readonly after?: (field: ProjectField, place: number) => React.ReactNode;
}

/** One field's row: its value's quiet button, which opens its editor (a tick is ticked where it is). */
const FieldRow = ({
  field,
  place,
  props,
}: {
  readonly field: ProjectField;
  readonly place: number;
  readonly props: ItemFieldsSectionProps;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const { editing, open, close, button } = usePropEditor();
  const { item, canEdit, people, valuePeople = people } = props;
  const value = item.values?.[placeKey(place)];
  const none = <span className="text-ink-tertiary">{t(noneOf(field.kind))}</span>;
  // A value the field no longer reads (its options gone since) reads as none, as in its List cell.
  const shown =
    (value === undefined
      ? null
      : fieldValueOf(t, locale, field, value, valuePeople, { choices: PANEL_CHOICES })) ?? none;
  const href = value === undefined ? null : openAddressOf(field, value);
  /*
   * A link's or an address's value and its open action are one line (#2198): the row's value cell wraps what it holds, and
   * an address wider than the row would put the action under it alone, the row twice as tall. Held together, the address is
   * cut and the action stays at its end.
   */
  const withOpen = (valued: React.ReactNode): React.ReactNode =>
    href === null ? (
      valued
    ) : (
      // The row's own gap between the value and its action (`gap-2`, `Prop`), kept inside the group.
      <span className="flex max-w-full min-w-0 items-center gap-2">
        {valued}
        <OpenAddress field={field} href={href} />
      </span>
    );
  const after = props.after?.(field, place);
  if (!canEdit)
    return (
      <Prop glyph={glyphOf(field)} label={field.name}>
        {withOpen(<span className={cn('min-w-0 text-ink', href !== null && 'flex')}>{shown}</span>)}
        {after}
      </Prop>
    );
  const words = valueWords(t, locale, field, value, valuePeople) ?? t(noneOf(field.kind));
  const ticked = value === true;
  return (
    <Prop glyph={glyphOf(field)} label={field.name}>
      {withOpen(
        /* The pull-left is the wrapper's: on the button, a flex item's negative margin is taken out of its own width. */
        <span className="relative -ml-2 flex min-w-0">
          <button
            ref={button}
            type="button"
            {...(field.kind === 'checkbox'
              ? { role: 'checkbox', 'aria-checked': ticked, 'aria-label': field.name }
              : { 'aria-label': `${field.name}: ${words}` })}
            {...(editing ? { 'data-state': 'open' } : {})}
            data-field={fieldColumnOf(field)}
            onClick={() => {
              if (field.kind === 'checkbox') {
                props.onChange(field, !ticked);
                return;
              }
              props.onBegin(field, place);
              open();
            }}
            className={cn(propButtonClasses, 'ml-0 max-w-full')}
          >
            {field.kind === 'checkbox' ? (
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-grid size-check place-items-center rounded-check border-check text-on-accent',
                    ticked
                      ? 'border-check-fill bg-check-fill'
                      : 'border-check-edge bg-table-surface',
                  )}
                >
                  {ticked ? <WorkGlyph name="check" size="xs" /> : null}
                </span>
                <span className={ticked ? 'text-ink' : 'text-ink-tertiary'}>
                  {t(ticked ? 'projects.fields.value.yes' : 'projects.fields.value.no')}
                </span>
              </span>
            ) : (
              shown
            )}
          </button>
          {editing ? (
            <FieldEditor
              field={field}
              value={value}
              label={t('projects.fields.editor.name', { field: field.name, key: props.itemKey })}
              members={props.members}
              people={people}
              me={props.me}
              leadId={props.leadId}
              today={props.today}
              onChoose={(chosen) => {
                props.onChange(field, chosen);
              }}
              onEnd={() => {
                close();
                props.onEnd(field, place);
              }}
              onDropped={() => {
                show({
                  tone: 'error',
                  message: t('projects.fields.save.dropped', {
                    field: field.name,
                    key: props.itemKey,
                  }),
                });
              }}
            />
          ) : null}
        </span>,
      )}
      {after}
    </Prop>
  );
};

/** The section's heading, with how many of the eight are used for who manages the fields. */
const FieldsHeading = ({
  id,
  count,
}: {
  readonly id: string;
  readonly count: number | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <h3 id={id} className="m-0 flex items-center justify-between text-row font-semibold text-ink">
      {t('projects.fields.panel.title')}
      {count === null ? null : (
        <span className="text-fine-loose font-normal text-ink-tertiary tabular-nums">
          {`${String(count)}/${String(FIELDS_PER_PROJECT_MAX)}`}
        </span>
      )}
    </h3>
  );
};

/** The project's fields and this item's values in them, under the item's own properties; nothing where it has none. */
export const ItemFieldsSection = (props: ItemFieldsSectionProps): React.JSX.Element | null => {
  const headingId = useId();
  const management = useFieldManagement();
  const { fields } = props;
  if (fields.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="mt-6">
      <FieldsHeading id={headingId} count={management?.canManage === true ? fields.length : null} />
      <dl className="mt-2 mb-0 flex flex-col gap-0-5 text-control">
        {fields.map((field, place) => (
          <FieldRow key={field.id} field={field} place={place} props={props} />
        ))}
      </dl>
    </section>
  );
};

/**
 * In a project with no fields, the invitation to a first one, for who may manage them. It stands after the description, not
 * where the values will: the fields come with the project's snapshot, so a panel opened by its address cannot keep room for it
 * while it waits, and the description would drop when it came (`projects-addendum.e2e.ts`, a phone's panel). The way to it is
 * the List's kind menu.
 */
export const ItemFieldsInvite = ({
  fields,
}: {
  readonly fields: readonly ProjectField[];
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const headingId = useId();
  const management = useFieldManagement();
  if (fields.length > 0 || management?.canManage !== true) return null;
  return (
    <section aria-labelledby={headingId} className="mt-8">
      <FieldsHeading id={headingId} count={null} />
      <div className="mt-2 flex flex-wrap items-center gap-3 text-control text-ink-tertiary">
        <p className="m-0">{t('projects.fields.panel.invite')}</p>
        <WorkMenu
          label={t('projects.fields.kindMenu')}
          trigger={
            <WorkButton
              tier="secondary"
              height="small"
              press="grown"
              glyph="plus"
              onPointerEnter={management.preload}
            >
              {t('projects.fields.add')}
            </WorkButton>
          }
        >
          <KindChoices count={0} onPick={management.addField} />
        </WorkMenu>
      </div>
    </section>
  );
};
