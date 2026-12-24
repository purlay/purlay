/** The item panel's description (`item-panel.tsx`), written formatted (D-384): saved by its button and when the person leaves it. */
import { useCallback, useId, useLayoutEffect, useRef } from 'react';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { MarkdownText } from './markdown-text';
import { DescriptionEditor } from './description-editor';
import { WorkButton } from './parts/work-button';
import type { OptimisticChanges } from './optimistic-change';
import { useDescriptionDraft } from './use-description-draft';
import { characters } from './work-item-text';

/**
 * The Save button goes as what was written lands. Reached by Tab, whose leaving the field is that save, it would take the focus
 * with it to the page: the focus goes back to the field, a Tab before it.
 */
const useFocusBackFromSave = (
  drawn: boolean,
): {
  readonly section: React.Ref<HTMLElement>;
  readonly saveButton: React.Ref<HTMLSpanElement>;
} => {
  const section = useRef<HTMLElement>(null);
  const wentWithFocus = useRef(false);
  const saveButton = useCallback((holder: HTMLSpanElement | null) => {
    if (holder === null) return undefined;
    return (): void => {
      wentWithFocus.current = holder.contains(document.activeElement);
    };
  }, []);
  useLayoutEffect(() => {
    if (drawn || !wentWithFocus.current) return;
    wentWithFocus.current = false;
    section.current?.querySelector<HTMLElement>('[role="textbox"], textarea')?.focus();
  }, [drawn]);
  return { section, saveButton };
};

/**
 * The description: saved by its button, not on every key, against the item as it was read, and saved as well when the person
 * leaves it, by moving the focus away, closing the panel or opening another item (G0c UX-H1). Somebody else's write since
 * refuses the save (nothing is lost): their description is shown, the toast says who changed it, and Use mine saves the
 * person's text again.
 *
 * - **Nothing typed is lost to a save on its way** (audit F3): a save asked for while one is out is held, and sent, the latest
 *   text, against the item as the first left it, once the first has its answer, whether or not the panel is still open. The
 *   field stays the person's until the item read back holds what they wrote; their own save is never taken for somebody else's.
 * - **A description over the limit is never dropped unsaid** (audit F4): leaving it says it was not saved, offers to copy it,
 *   and keeps it for the item's next opening.
 * - **Refused as stale each time it is sent**, the description itself untouched, it is kept and said the same way (#2490).
 */
export const Description = ({
  item,
  itemKey,
  people,
  readOnly,
  onEscape,
  changes,
}: {
  /** The screen's one way of writing an item, which the save goes through. */
  readonly changes: OptimisticChanges;
  readonly item: WorkItem;
  readonly itemKey: string;
  readonly people: readonly User[];
  readonly readOnly: boolean;
  /** Escape in the text closes the panel, as Escape anywhere in it does; what was written is saved as it closes. */
  readonly onEscape: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const { draft, busy, tooLong, change, save, leave } = useDescriptionDraft({
    item,
    itemKey,
    people,
    readOnly,
    changes,
  });
  const canSave = !readOnly && draft !== null;
  const { section, saveButton } = useFocusBackFromSave(canSave);
  const heading = (
    <h3 id={id} className="m-0 text-row font-semibold text-ink">
      {t('projects.panel.description')}
    </h3>
  );
  return (
    <section ref={section} aria-labelledby={id} className="mt-8">
      {readOnly ? (
        <>
          <div className="mb-3 flex min-h-control items-center gap-2">{heading}</div>
          {item.body === '' ? (
            <p aria-labelledby={id} className="m-0 text-prose text-ink-tertiary">
              —
            </p>
          ) : item.bodyFormat === 'markdown' ? (
            // Drawn by the one renderer every written text goes through: no markup from the text, a link only to http,
            // https or mailto (D-101).
            <div data-description-body="" className="text-prose text-ink-secondary">
              <MarkdownText text={item.body} />
            </div>
          ) : (
            // Written plain, before the editor: drawn as typed, every mark a character, every line break kept.
            <p
              data-description-body=""
              className="m-0 text-prose break-words whitespace-pre-wrap text-ink-secondary"
            >
              {item.body}
            </p>
          )}
        </>
      ) : (
        <DescriptionEditor
          heading={heading}
          source={{ text: item.body, format: item.bodyFormat }}
          draft={draft}
          maxLength={WORK_ITEM_BODY_MAX}
          label={t('projects.panel.description')}
          placeholder={t('projects.panel.description.placeholder')}
          invalid={tooLong}
          describedBy={tooLong ? `${id}-hint` : undefined}
          onChange={change}
          onLeave={leave}
          onEscape={onEscape}
        />
      )}
      {draft !== null && tooLong && (
        <p id={`${id}-hint`} role="alert" className="mt-2 text-meta text-pill-red-ink">
          {t('projects.items.body.tooLong', {
            max: WORK_ITEM_BODY_MAX,
            count: characters(draft.text),
          })}
        </p>
      )}
      {canSave && (
        <div className="mt-2 flex justify-end">
          <span ref={saveButton} className="contents">
            <WorkButton
              tier="primary"
              height="control"
              disabled={tooLong}
              aria-busy={busy || undefined}
              // A press keeps the focus in the text, so the press is the one save, not a blur's save and then the press's.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                save();
              }}
            >
              {t('projects.panel.description.save')}
            </WorkButton>
          </span>
        </div>
      )}
    </section>
  );
};
