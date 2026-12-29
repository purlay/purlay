/** The sub-items of a template being changed (D-516): their titles, each set in by its level. What goes deeper comes with an item. */
import { useId } from 'react';
import type { ItemTemplateNode } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { FieldError, compactFieldClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { placedOf } from './template-fields';
import type { EditedTemplate } from './use-edited-template';

/** How far a sub-item is set in, by its level. */
const INDENT = ['pl-0', 'pl-6'] as const;

export const TemplateUnder = ({
  nodes,
  edited: { begun, titleSaid },
}: {
  /** The template's items, its own first: which stands under which. */
  readonly nodes: readonly ItemTemplateNode[];
  readonly edited: EditedTemplate;
}): React.JSX.Element => {
  const { t } = useI18n();
  const ids = useId();
  const { under } = begun.values;
  const placed = placedOf(under);
  const levels = new Map<string, number>();
  for (const { key, parentKey } of nodes)
    levels.set(key, parentKey === undefined ? 0 : (levels.get(parentKey) ?? 0) + 1);
  return (
    <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
      {placed.map((row, at) => {
        const { key, title } = row;
        const said = titleSaid(title);
        return (
          <li key={key} className={INDENT[(levels.get(key) ?? 1) - 1]}>
            <div className="flex items-center gap-2">
              <WorkGlyph name="sub" size="sm" className="shrink-0 text-ink-tertiary" />
              <input
                value={title}
                autoComplete="off"
                aria-label={t('projects.itemTemplates.underTitle', { place: at + 1 })}
                {...(said === null
                  ? {}
                  : { 'aria-invalid': true, 'aria-describedby': `${ids}-${key}` })}
                onChange={({ target: { value } }) => {
                  begun.change({
                    under: under.map((each) => (each === row ? { ...each, title: value } : each)),
                  });
                }}
                className={cn(compactFieldClasses, 'max-narrow:h-touch')}
              />
            </div>
            {said === null ? null : <FieldError id={`${ids}-${key}`}>{said}</FieldError>}
          </li>
        );
      })}
    </ul>
  );
};
