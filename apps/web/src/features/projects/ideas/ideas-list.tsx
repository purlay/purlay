/**
 * A tab's ideas in their groups (D-451, approved design): in a raised table, the column names on their band, each group a
 * heading pill with its count and a quiet line saying what the group is, its rows under it. The rows are links reached by one
 * Tab, the arrows (↑ ↓ Home End) moving the focus among them; a digit on a row and the other single keys are the screen's
 * (`ideas-screen.tsx`). A group's count is said only when the list is whole: half a list never counts a group short.
 */
import type { Idea, WorkspaceMember } from '@purlay/types';
import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { pillLook } from '../parts/pill';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { IDEA_COL, IdeaRow, type IdeaRowAuthor } from './idea-row';
import { ideasSearch, type IdeaGroupId, type IdeaGroup, type IdeasAddress } from './ideas-model';

const GROUP_GLYPH: Readonly<Record<IdeaGroupId, WorkGlyphName>> = {
  new: 'dot',
  evaluating: 'trend',
  do: 'check',
  later: 'clock',
  no: 'ban',
};

const ROW = '[data-idea-row]';

/** The arrows among the rows: the focus moves, the row reached by Tab with it. */
const moveFocus = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const from = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(ROW) : null;
  if (from === null) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)];
  const at = rows.indexOf(from);
  const to =
    event.key === 'Home'
      ? rows[0]
      : event.key === 'End'
        ? rows.at(-1)
        : rows[at + (event.key === 'ArrowDown' ? 1 : -1)];
  event.preventDefault();
  to?.focus();
};

interface IdeasListProps {
  readonly groups: readonly IdeaGroup[];
  readonly address: IdeasAddress;
  readonly slug: string;
  readonly members: readonly WorkspaceMember[] | undefined;
  /** Every page is here: the groups' counts are whole. */
  readonly whole: boolean;
  readonly more: { readonly loading: boolean; readonly onMore: () => void } | null;
}

export const IdeasList = ({
  groups,
  address,
  slug,
  members,
  whole,
  more,
}: IdeasListProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const authors = useMemo(() => {
    const byId = new Map<string, IdeaRowAuthor>();
    for (const member of members ?? [])
      byId.set(member.user.id, { name: member.user.displayName, username: member.user.username });
    return byId;
  }, [members]);
  // The row Tab reaches: the one the focus was last on, else the open one, else the first.
  const [focused, setFocused] = useState<string | null>(null);
  const drawn = (id: string | null): boolean =>
    id !== null && groups.some((group) => group.ideas.some((idea) => idea.id === id));
  const reachable = drawn(focused)
    ? focused
    : drawn(address.ideaId)
      ? address.ideaId
      : (groups[0]?.ideas[0]?.id ?? null);
  const searchOf = (idea: Idea): string =>
    ideasSearch({ ...address, ideaId: idea.id, capture: false }).slice(1);
  return (
    <div
      className={cn(
        TABLE_FRAME,
        'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-x-transparent',
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          'flex h-9 items-center gap-3 px-4 text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden',
          TABLE_HEAD,
        )}
      >
        <span className={IDEA_COL.key} />
        <span className="min-w-0 flex-1">{t('projects.ideas.column.idea')}</span>
        <span className={IDEA_COL.trace}>{t('projects.ideas.column.trace')}</span>
        <span className={IDEA_COL.score}>{t('projects.ideas.column.score')}</span>
        <span className={IDEA_COL.votes}>{t('projects.ideas.column.votes')}</span>
        <span className={IDEA_COL.source}>{t('projects.ideas.column.source')}</span>
        <span className={cn(IDEA_COL.author, 'text-right')}>
          {t('projects.ideas.column.author')}
        </span>
      </div>
      <div
        onKeyDown={moveFocus}
        onFocus={(event) => {
          const row =
            event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(ROW) : null;
          const id = row?.dataset['ideaRow'];
          if (id !== undefined) setFocused(id);
        }}
      >
        {groups.map((group) => {
          const headingId = `ideas-group-${group.id}`;
          return (
            <section
              key={group.id}
              aria-labelledby={headingId}
              className="not-first:border-t-hairline border-table-divider"
            >
              <div className="flex min-h-12 items-center gap-3 px-4 py-2 max-phone:flex-wrap max-phone:gap-x-3 max-phone:gap-y-1">
                <h2 id={headingId} className={cn(pillLook('neutral', 'group'), 'm-0 font-medium')}>
                  <WorkGlyph name={GROUP_GLYPH[group.id]} size="sm" />
                  {t(`projects.ideas.group.${group.id}`)}
                  {whole ? (
                    <span className="ml-0-5 font-normal text-ink-tertiary tabular-nums">
                      {format.number(group.ideas.length)}
                    </span>
                  ) : null}
                </h2>
                <span className="text-meta text-ink-tertiary">
                  {t(`projects.ideas.groupNote.${group.id}`)}
                </span>
              </div>
              <ul
                aria-labelledby={headingId}
                className="m-0 list-none border-t-hairline border-table-divider p-0"
              >
                {group.ideas.map((idea) => (
                  <IdeaRow
                    key={idea.id}
                    idea={idea}
                    slug={slug}
                    search={searchOf(idea)}
                    author={idea.authorId === null ? null : (authors.get(idea.authorId) ?? null)}
                    open={idea.id === address.ideaId}
                    reachable={idea.id === reachable}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {more === null ? null : (
        <div className="flex justify-center border-t-hairline border-table-divider px-4 py-3">
          <WorkButton tier="ghost" disabled={more.loading} onClick={more.onMore}>
            {t(more.loading ? 'projects.ideas.loadingMore' : 'projects.ideas.more')}
          </WorkButton>
        </div>
      )}
    </div>
  );
};
