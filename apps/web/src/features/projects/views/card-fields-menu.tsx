/**
 * The project's fields in the Board's Card options (D-457, F7, the approved `board-menu` screen): under the card's own lines,
 * "This project's fields" with their count of the eight, a check per field that shows it on the cards of this view or hides it,
 * and, for who may manage them, Add field. A field starts hidden here: a new one is shown by checking it. A check keeps the menu
 * open, so the cards are seen to change at once.
 */
import { FIELDS_PER_PROJECT_MAX } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { glyphOf } from '../fields/field-kinds';
import { useFieldManagement } from '../fields/field-management';
import { KindChoices } from '../fields/field-menus';
import { fieldColumnOf } from '../fields/field-text';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenuCheck,
  WorkMenuGroup,
  WorkMenuNote,
  WorkMenuSeparator,
  WorkMenuSub,
} from '../parts/work-menu';

export const CardFieldsSection = ({
  card,
  onCard,
}: {
  /** The fields the cards show, by their columns' keys. */
  readonly card: ReadonlySet<string>;
  readonly onCard: (card: readonly string[]) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  if (management === null) return null;
  const { fields, canManage } = management;
  // Nothing to show and nothing the person may do: the section would only be a heading.
  if (fields.length === 0 && !canManage) return null;
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuGroup
        label={t('projects.board.cardFieldsHeading', {
          count: fields.length,
          max: FIELDS_PER_PROJECT_MAX,
        })}
      >
        {fields.map((field) => {
          const key = fieldColumnOf(field);
          return (
            <WorkMenuCheck
              key={field.id}
              checked={card.has(key)}
              onCheckedChange={(shown) => {
                // Written over the fields there are now: a field deleted since is no longer named.
                const next = fields
                  .map(fieldColumnOf)
                  .filter((each) => (each === key ? shown : card.has(each)));
                onCard(next);
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <WorkGlyph name={glyphOf(field)} className="shrink-0 text-ink-tertiary" />
                <span className="min-w-0 truncate">{field.name}</span>
              </span>
            </WorkMenuCheck>
          );
        })}
        <WorkMenuNote>
          {fields.length === 0
            ? t('projects.fields.popover.none')
            : t('projects.board.cardFieldsNote')}
        </WorkMenuNote>
      </WorkMenuGroup>
      {canManage ? (
        <WorkMenuSub glyph="plus" label={t('projects.fields.add')}>
          <KindChoices count={fields.length} onPick={management.addField} />
        </WorkMenuSub>
      ) : null}
    </>
  );
};
