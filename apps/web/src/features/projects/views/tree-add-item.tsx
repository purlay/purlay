/** A stage's add line in the List (`tree-view.tsx`). */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useWorkspace } from '../../shell/workspace';
import { useNewTitle } from '../item-change';
import { FieldError } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { useWorkToast } from '../parts/work-toast';
import { useProjectsApi } from '../projects-api';

/** A stage's add line, typing: a title and Enter adds it under the stage and keeps the line open for the next. */
export const AddItem = ({
  stage,
  projectId,
  onClose,
  onSaid,
}: {
  readonly stage: SnapshotItem;
  readonly projectId: string;
  readonly onClose: () => void;
  /** How tall the reason said under the line is, in pixels, 0 for none: the List draws the line that much taller (G0a B2). */
  readonly onSaid: (height: number) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const reasonId = useId();
  const [saving, setSaving] = useState(0);
  const said = title.reason !== null;
  const reasonBox = useRef<HTMLDivElement>(null);
  // The reason wraps as the window narrows: its height is read as drawn, and again whenever it changes.
  useLayoutEffect(() => {
    const box = reasonBox.current;
    onSaid(box?.offsetHeight ?? 0);
    if (box === null) return;
    const watch =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            onSaid(box.offsetHeight);
          });
    watch?.observe(box);
    return (): void => {
      watch?.disconnect();
      // The line closes with its reason: it is drawn its own height again.
      onSaid(0);
    };
  }, [title.reason, onSaid]);
  return (
    <div className="flex h-full flex-col">
      <form
        className={cn(
          'flex min-h-0 flex-1 items-center gap-2 rounded-md bg-table-surface pl-11',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          const asked = title.take();
          if (asked === null) return;
          setSaving((was) => was + 1);
          api
            .createWorkItem(workspace.id, { title: asked, projectId, parentId: stage.id })
            .then(async () => {
              await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
            })
            .catch((failure: unknown) => {
              title.giveBack(asked);
              show({ message: `${t('projects.items.new.failed')} ${describe(failure)}` });
            })
            .finally(() => {
              setSaving((was) => was - 1);
            });
        }}
      >
        <WorkGlyph name="task" className="text-ink-tertiary" />
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
          <input
            // The line opens to be typed in: the person asked for it.
            autoFocus
            value={title.title}
            autoComplete="off"
            placeholder={t('projects.list.newTitle')}
            {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
            onChange={(event) => {
              title.change(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {saving > 0 && (
          <span className="pr-3 text-fine-loose text-ink-tertiary">
            {t('projects.list.saving')}
          </span>
        )}
      </form>
      {title.reason === null ? null : (
        <div ref={reasonBox} className="flex shrink-0 flex-col pb-2 pl-11">
          <FieldError id={reasonId}>{title.reason}</FieldError>
        </div>
      )}
    </div>
  );
};
