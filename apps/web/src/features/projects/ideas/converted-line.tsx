/** What the convert dialog says of an idea that is work by now (D-450 §11), and of what was named for it and is not in it. */
import { useId } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useReferencedItem } from '../../content/references/use-referenced-item';
import { useWorkspace } from '../../shell/workspace';
import { WorkGlyph } from '../parts/work-glyph';
import { useLeftSubItems } from './convert-draft';

/** A sentence with a lock, as the panel says a limit. */
export const LockedLine = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <p className="m-0 mt-4 flex items-start gap-2 rounded-md bg-surface-well px-3 py-2-5 text-row text-ink">
    <WorkGlyph name="lock" size="sm" className="mt-0-5 shrink-0 text-ink-tertiary" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </p>
);

/**
 * An idea already turned into work names it by its key once the item is read, and plainly until then. Sub-items named here that the
 * work may lack are listed under it: a convert whose answer was lost, or somebody else's, was made without them.
 */
export const ConvertedLine = ({
  ideaId,
  ideaKey: key,
  itemId,
}: {
  readonly ideaId: string;
  readonly ideaKey: string;
  readonly itemId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const item = useReferencedItem(workspace.id, itemId);
  const itemKey = item.kind === 'item' ? item.item.key : null;
  const left = useLeftSubItems(ideaId);
  const leftId = useId();
  return (
    <>
      <LockedLine>
        {itemKey === null
          ? t('projects.ideas.convert.why.convertedPlain', { key })
          : t('projects.ideas.convert.why.converted', { key, item: itemKey })}
      </LockedLine>
      {left.length === 0 ? null : (
        <>
          <p id={leftId} className="mt-4 mb-0 text-meta text-ink-secondary">
            {t('projects.ideas.convert.left')}
          </p>
          <ul aria-labelledby={leftId} className="mt-2 flex list-disc flex-col gap-1 pl-5">
            {left.map((title, at) => (
              <li key={at} className="text-row wrap-anywhere text-ink select-text">
                {title}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
};
