/**
 * The Fields button of a view's toolbar (notion-gap #1, the approved views design's Fields after Sort): a menu of the view's
 * fields, each a box that shows or hides it, the menu staying open so several are set in one visit; the count beside the name
 * says how many are hidden past the default. Any list of fields from `view-fields.ts` — the List's columns, a Board card's lines —
 * so the List and the Board share one control. What it changes is the view's state, so a saved view keeps it and Modified
 * says it.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { DEFAULT_HIDDEN, canonicalHidden, sameHidden, type ViewField } from './view-fields';
import { WorkButton } from './work-button';
import { WorkMenu, WorkMenuCheck, WorkMenuItem, WorkMenuSeparator } from './work-menu';

export const FieldsPicker = ({
  fields,
  hidden,
  onHidden,
  className,
}: {
  readonly fields: readonly ViewField[];
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (next: readonly string[]) => void;
  readonly className?: string;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const shownCount = fields.filter((field) => !hidden.has(field.key)).length;
  const isDefault = sameHidden([...hidden], DEFAULT_HIDDEN);
  return (
    <WorkMenu
      align="end"
      label={t('projects.toolbar.fieldsLabel')}
      trigger={
        <WorkButton glyph="eye" {...(className === undefined ? {} : { className })}>
          {t('projects.toolbar.fields')}
          <span className="font-normal text-ink-tertiary tabular-nums">
            {format.number(shownCount)}
          </span>
        </WorkButton>
      }
    >
      {fields.map((field) => (
        <WorkMenuCheck
          key={field.key}
          checked={!hidden.has(field.key)}
          onCheckedChange={(shown) => {
            const next = new Set(hidden);
            if (shown) next.delete(field.key);
            else next.add(field.key);
            onHidden(canonicalHidden([...next]));
          }}
        >
          {t(field.label)}
        </WorkMenuCheck>
      ))}
      {isDefault ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuItem
            glyph="reset"
            onSelect={() => {
              onHidden(DEFAULT_HIDDEN);
            }}
          >
            {t('projects.toolbar.fieldsReset')}
          </WorkMenuItem>
        </>
      )}
    </WorkMenu>
  );
};
