/** The item panel's sub-items (`item-panel.tsx`). */
import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_DEPTH_MAX, itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { useNewTitle, useCreateItem } from './item-change';
import { FieldError } from './parts/work-field';
import { DOT_TEXT, hueOfTone } from './parts/pill';
import { StatusGlyph } from '../../ui/status-glyph';
import { Face } from './parts/face';
import { WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { shortDay } from './health-words';
import { patchSnapshot, snapshotItemOf } from './project-store';
import { refusalWords } from './project-work';
import { blockedProps } from './blocking';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from './parts/blocked-chip';
import { useDescribeWorkFailure } from './projects-api';
import type { ProjectWork } from './views/project-views';

/** A status's hue and shape, as the project names them. */
export const statusLook = (
  work: ProjectWork,
  statusId: string,
): {
  readonly name: string;
  readonly hue: ReturnType<typeof hueOfTone>;
  readonly shape: 'dashed' | 'half' | 'three_quarters' | 'check';
} => {
  const status = work.project.statuses.find((each) => each.id === statusId);
  return {
    name: status?.name ?? '',
    hue: hueOfTone(status?.tone ?? 'neutral'),
    shape: status?.glyph ?? 'dashed',
  };
};

/** Its sub-items: how many are done, a bar, each a row that opens in the panel; Add where a level is left. */
export const SubItems = ({
  work,
  item,
  people,
  canEdit,
  onOpen,
  asked,
}: {
  readonly work: ProjectWork;
  readonly people: readonly User[];
  readonly item: SnapshotItem;
  readonly canEdit: boolean;
  /** Opens a sub-item in the panel. */
  readonly onOpen: (itemId: string) => void;
  /** When the add line was asked for from elsewhere (the item menu's Add sub-item): it opens then, once each time. */
  readonly asked?: number;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const id = useId();
  const [adding, setAdding] = useState(false);
  const title = useNewTitle(t);
  const reasonId = useId();
  const said = title.reason !== null;
  // How many of its sub-items are on their way: the line stays open to the next title meanwhile.
  const { saving, create } = useCreateItem(title);
  const addButton = useRef<HTMLButtonElement>(null);
  const children = work.items.filter((each) => each.parentId === item.id);
  const done = children.filter((child) => child.state === 'done').length;
  const canAdd =
    canEdit &&
    // Nothing sits under an item in no project (the server's rule): no sub-item is offered there.
    work.noProject === undefined &&
    item.depth < WORK_ITEM_DEPTH_MAX &&
    item.state === 'open' &&
    work.project.archivedAt === null;
  useEffect(() => {
    if (asked !== undefined && canAdd) setAdding(true);
  }, [asked, canAdd]);
  if (children.length === 0 && !canAdd) return null;
  const share = children.length === 0 ? 0 : Math.round((done / children.length) * 100);
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="mb-3 flex items-center gap-2">
        <h3 id={id} className="m-0 text-row font-semibold text-ink">
          {t('projects.panel.children')}
        </h3>
        {children.length > 0 && (
          <span className="text-fine-loose text-ink-tertiary tabular-nums">
            {t('projects.panel.subItemsDone', { done, count: children.length })}
          </span>
        )}
        {canAdd && (
          <WorkIconButton
            ref={addButton}
            glyph="plus"
            label={t('projects.panel.addChild')}
            className="ml-auto"
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>
      {children.length > 0 && (
        <>
          <div
            aria-hidden="true"
            className="mb-2 h-1 w-full overflow-hidden rounded-bar bg-progress-track"
          >
            <i
              className="block h-full rounded-bar bg-accent"
              style={{ width: `${String(share)}%` }}
            />
          </div>
          <ul className="m-0 border-t-hairline border-table-divider p-0">
            {children.map((child) => {
              const look = statusLook(work, child.statusId);
              const assignee = people.find((person) => person.id === child.assigneeId);
              const late =
                child.state !== 'done' && child.dueOn !== null && child.dueOn < work.today;
              return (
                <li key={child.id} className="list-none">
                  <button
                    type="button"
                    data-sub-item=""
                    onClick={() => {
                      onOpen(child.id);
                    }}
                    className="flex min-h-10 w-full items-center gap-2 border-b-hairline border-table-divider px-1 text-left text-row font-normal transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus"
                  >
                    <span className={DOT_TEXT[look.hue]}>
                      <StatusGlyph shape={look.shape} size="sm" />
                    </span>
                    <VisuallyHidden>{`${look.name}: `}</VisuallyHidden>
                    <span className="min-w-12 shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                      {itemKeyOf(work.project.key, child.number)}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate max-phone:whitespace-normal',
                        child.state === 'done' ? 'text-ink-tertiary' : 'text-ink',
                      )}
                    >
                      {child.title}
                    </span>
                    <SubItemBlocking work={work} itemId={child.id} />
                    {child.dueOn !== null && (
                      <span
                        className={cn(
                          'shrink-0 text-meta-loose whitespace-nowrap tabular-nums',
                          late ? 'font-medium text-pill-red-ink' : 'text-ink-secondary',
                        )}
                      >
                        {shortDay(locale, child.dueOn)}
                      </span>
                    )}
                    {assignee !== undefined && (
                      <Face
                        name={assignee.displayName}
                        username={assignee.username}
                        size="sm"
                        label={assignee.displayName}
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {adding && (
        <div className="mt-2">
          <form
            className={cn(
              'flex h-11 items-center gap-2 rounded-md bg-table-surface px-2',
              said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
            )}
            onSubmit={(event) => {
              event.preventDefault();
              create((asked) => ({ title: asked, projectId: work.project.id, parentId: item.id }), {
                failed: (failure) => ({
                  message: `${t('projects.items.new.failed')} ${refusalWords(t, describe, failure, work.project, work.items, item)}`,
                }),
                // Drawn under the item at once from its answer; the overview's counts are read again.
                made: async (made) => {
                  const row = snapshotItemOf(made);
                  if (row !== null) patchSnapshot(client, workspace.id, work.project.id, row);
                  await client.invalidateQueries({
                    queryKey: [...keys.workItems(workspace.id), 'overview'],
                  });
                },
              });
            }}
          >
            <WorkGlyph name="task" className="text-ink-tertiary" />
            <label className="min-w-0 flex-1">
              <VisuallyHidden>{t('projects.panel.addChild')}</VisuallyHidden>
              <input
                // The field is what Add sub-item asked for: it takes focus when it appears.
                autoFocus
                value={title.title}
                autoComplete="off"
                aria-busy={saving > 0}
                placeholder={t('projects.panel.addChild.placeholder')}
                {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
                onChange={(event) => {
                  title.change(event.target.value);
                }}
                onPaste={title.paste}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    setAdding(false);
                    title.clear();
                    // The line goes with its focus: Add sub-item, which opened it, takes it back.
                    addButton.current?.focus();
                  }
                }}
                className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
              />
            </label>
          </form>
          {title.reason === null ? null : <FieldError id={reasonId}>{title.reason}</FieldError>}
        </div>
      )}
    </section>
  );
};

/** A sub-item line's Blocked and Blocks chips, after its title (plan G2.6), with the sentences a screen reader hears. */
const SubItemBlocking = ({
  work,
  itemId,
}: {
  readonly work: ProjectWork;
  readonly itemId: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { blockedCount, firstBlocker, blocksCount } = blockedProps(work, itemId);
  return (
    <>
      {blockedCount > 0 ? (
        <>
          <BlockedChip itemId={itemId} count={blockedCount} />
          <VisuallyHidden>{blockedSentence(t, firstBlocker, blockedCount)}</VisuallyHidden>
        </>
      ) : null}
      {blocksCount > 0 ? (
        <>
          <BlocksChip count={blocksCount} />
          <VisuallyHidden>{blocksSentence(t, blocksCount)}</VisuallyHidden>
        </>
      ) : null}
    </>
  );
};
