/**
 * A project's fields as the List's column heads (D-457, D-458): each its kind's glyph and its name; for who may manage the
 * fields, the head is the button of its menu, Edit… and Delete… (`FieldManageChoices`), as the Fields popover's rows offer. A
 * field's column is sorted, grouped and hidden from the toolbar's Sort, Group and Fields (F6), not from its head.
 */
import type { ProjectField } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { HeadCellAttributes } from '../../../ui/windowed-rows';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu } from '../parts/work-menu';
import { HeadGlyph } from '../views/sort-head';
import { glyphOf } from './field-kinds';
import { useFieldManagement } from './field-management';
import { FieldManageChoices } from './field-menus';
import { atEnd, fieldColumnOf } from './field-text';

/** A head's box and its words: the List's other heads' (`column-head.tsx`), a number's at the end edge. */
const HEAD = 'flex h-full min-w-0 items-center gap-1 focus-visible:-outline-offset-focus';
const WORDS = 'px-2';
const WORDS_AT_END = 'justify-end pr-4 pl-2';

export const FieldHeads = ({
  fields,
  firstColIndex,
  cell,
}: {
  readonly fields: readonly ProjectField[];
  /** The place of the first field's column among the drawn ones (`aria-colindex`). */
  readonly firstColIndex: number;
  readonly cell: (column: string) => HeadCellAttributes;
}): React.JSX.Element => {
  const { t } = useI18n();
  const management = useFieldManagement();
  return (
    <>
      {fields.map((field, at) => {
        const key = fieldColumnOf(field);
        const words = atEnd(field) ? WORDS_AT_END : WORDS;
        const name = (
          <>
            <HeadGlyph name={glyphOf(field)} />
            <span className="truncate">{field.name}</span>
          </>
        );
        if (management?.canManage !== true)
          return (
            <div
              key={key}
              role="columnheader"
              aria-colindex={firstColIndex + at}
              data-head-col={key}
              {...cell(key)}
              className={cn(HEAD, words, 'bg-table-head')}
            >
              {name}
            </div>
          );
        return (
          <div
            key={key}
            role="columnheader"
            aria-colindex={firstColIndex + at}
            data-head-col={key}
            className="relative flex h-full min-w-0 bg-table-head"
          >
            <WorkMenu
              align={atEnd(field) ? 'end' : 'start'}
              label={t('projects.fields.rowMenu', { name: field.name })}
              trigger={
                <button
                  type="button"
                  {...cell(key)}
                  onPointerEnter={management.preload}
                  className={cn(
                    HEAD,
                    words,
                    'group/head w-full cursor-pointer text-left font-medium hover:bg-table-hover data-[state=open]:bg-table-hover',
                  )}
                >
                  {name}
                  {/* A number's words stand at the end edge, over its values: its chevron goes to the start edge. */}
                  <WorkGlyph
                    name="chevron"
                    size="xs"
                    className={cn(
                      'shrink-0 text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover/head:opacity-100 group-focus-visible/head:opacity-100 coarse:opacity-100',
                      atEnd(field) ? 'order-first mr-auto' : 'ml-auto',
                    )}
                  />
                </button>
              }
            >
              <FieldManageChoices
                field={field}
                onEdit={management.editField}
                onDelete={management.deleteField}
              />
            </WorkMenu>
          </div>
        );
      })}
    </>
  );
};
