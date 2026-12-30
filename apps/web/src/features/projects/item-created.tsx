/** The item's making, as the first line of its activity: who made it and when, or that a repeat did, on its day (D-521). */
import type { User } from '@purlay/types';
import type { ItemRead } from '../../data/endpoints/projects-item-repeats';
import { useI18n } from '../../i18n/i18n-provider';
import { WorkGlyph } from './parts/work-glyph';

export interface ItemMaking {
  /** Whose it is: who made it, or who set the repeat that did. */
  readonly by: string | null;
  readonly isByRepeat: boolean;
  readonly at: string;
}

/** Null until the item is read whole. */
export const makingOf = (item: ItemRead | undefined): ItemMaking | null =>
  item === undefined
    ? null
    : { by: item.createdBy, isByRepeat: item.madeByRepeat === true, at: item.createdAt };

export const ItemCreated = ({
  by,
  isByRepeat,
  at,
  people,
}: ItemMaking & { readonly people: readonly User[] }): React.JSX.Element => {
  const { t, locale } = useI18n();
  const maker = people.find((person) => person.id === by);
  const name =
    maker?.displayName ??
    (by === null ? t('projects.comments.unknownAuthor') : t('projects.comments.former'));
  const day = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
    new Date(at),
  );
  const [before = '', after = ''] = t('projects.panel.created', {
    name: '\u0000',
    date: day,
  }).split('\u0000');
  return (
    <li className="flex list-none items-center gap-3 pl-1 text-control font-normal text-ink-tertiary">
      <span aria-hidden="true" className="grid w-5 place-items-center text-ink-faint">
        <WorkGlyph name={isByRepeat ? 'repeat' : 'edit'} size="sm" />
      </span>
      <span>
        {isByRepeat ? (
          t('projects.panel.createdByRepeat', { date: day })
        ) : (
          <>
            {before}
            <b className="font-medium text-ink-secondary">{name}</b>
            {after}
          </>
        )}
      </span>
    </li>
  );
};
