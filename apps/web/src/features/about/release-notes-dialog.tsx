/**
 * The notes of a release, in a window (D-248, D-261): what changed, each line as the markdown it was written in —
 * a name in code — drawn by the same renderer a message is.
 *
 * What a release is *about* comes first, when it has anything: a light blue block with each big thing as a
 * title and its sentence. Then every category is an ordinary list under a quiet heading — a coloured dot and a word,
 * never a pill, which would read as a button — with the area of each line as a small label above its
 * words and a hairline between lines. The window scrolls inside itself and draws its bar only under the pointer.
 *
 * It is the product's one dialog (`ui/dialog.tsx`): labelled by its title, described by the date, focus held in it,
 * Escape and a click on the scrim closing it. A new version opens it with confetti thrown over it; where it is
 * opened and when is the caller's business.
 */
import type { ReleaseNotes, ReleaseNotesGroup } from '@purlay/types';
import { useEffect } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { celebrate, endCelebration } from '../../ui/celebrate';
import { cn } from '../../ui/cn';
import { Dialog } from '../../ui/dialog';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { renderContent } from '../content/render-content';

/**
 * A bullet as the window shows it. It cites the decision behind it, `(D-317)`: that is for the repository's readers,
 * not for the window. And in the changelog it runs on from its area (`**Messages:** a message…`), so it starts in
 * lower case; standing alone under its area's label it is a sentence, and starts with a capital.
 */
export const readableNote = (body: string): string => {
  const plain = body.replace(/\s*\(D-\d+(?:[,;]\s*D-\d+)*\)/g, '');
  // A first word with a capital of its own is a name (`iOS`, `GitHub`) and stays as it is written.
  const first = /^\S*/.exec(plain)?.[0] ?? '';
  if (first !== first.toLocaleLowerCase('en')) return plain;
  return plain.charAt(0).toLocaleUpperCase('en') + plain.slice(1);
};

type ReleaseNotesItem = ReleaseNotesGroup['items'][number];

/**
 * A category's bullets with the ones of one area together, in the order the areas first appear, and each area named once, on
 * the first of its bullets (`heading`): a release with three bullets about Projects says Projects once, not three times. A
 * bullet with no area has none to name: its words alone, and the bullets with no area follow one another where the first of them
 * stood. An area is the author's exact bold word, so two spellings are two areas.
 */
export const areaRuns = (
  items: readonly ReleaseNotesItem[],
): { readonly item: ReleaseNotesItem; readonly heading: string | null }[] => {
  const areas = [...new Set(items.map((item) => item.area))];
  return areas.flatMap((area) =>
    items
      .filter((item) => (area === null ? item.area === null : item.area === area))
      .map((item, index) => ({
        item,
        heading: area !== null && index === 0 ? area : null,
      })),
  );
};

/** The colour of each category's dot: a second voice beside its word, never the only one. */
const DOT: Readonly<Record<ReleaseNotesGroup['category'], string>> = {
  Featured: 'bg-accent',
  Added: 'bg-success',
  Changed: 'bg-accent',
  Deprecated: 'bg-ink-subtle',
  Removed: 'bg-ink-subtle',
  Fixed: 'bg-warning',
  Security: 'bg-danger',
};

export const ReleaseNotesDialog = ({
  notes,
  open,
  onOpenChange,
}: {
  readonly notes: ReleaseNotes;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element => {
  const { t, format, locale } = useI18n();
  // A release is a moment: confetti, a few seconds, over the window as it opens (reduced motion: none), and gone with it.
  useEffect(() => {
    if (!open) return;
    celebrate();
    return endCelebration;
  }, [open]);
  const featured = notes.groups.find((group) => group.category === 'Featured');
  const rest = notes.groups.filter((group) => group.category !== 'Featured');
  // In Turkish the big things are read in Turkish where the notes carry it; everything else is English, as written (D-459).
  const turkish = locale === 'tr';
  const featuredShown = (featured?.items ?? []).map((item) => ({
    ...item,
    area: turkish && item.tr !== null ? item.tr.area : item.area,
    body: turkish && item.tr !== null ? item.tr.body : readableNote(item.body),
  }));
  const englishRemains =
    rest.length > 0 || (featured?.items ?? []).some((item) => item.tr === null);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      focusFirst="dialog"
      title={t('releaseNotes.title', { version: notes.version })}
      description={t('releaseNotes.description', { date: format.date(`${notes.date}T12:00:00Z`) })}
      closeLabel={t('common.close')}
      footer={
        <Button
          variant="primary"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('releaseNotes.close')}
        </Button>
      }
    >
      {/* Long notes scroll inside the window; a keyboard reaches them by a stop of its own, or cannot scroll them. */}
      <div
        role="region"
        aria-label={t('releaseNotes.title', { version: notes.version })}
        tabIndex={0}
        // On a phone the window is a sheet the height of the screen: the notes take what the heading and the button
        // leave, rather than stopping at the desktop's cap with the rest of the sheet empty under the button.
        // `relative`: the names hidden in it are placed in it, or each is laid far below the window and the window scrolls to them.
        className="scrollbar-hover relative flex max-h-inbox-panel-list flex-col gap-6 overflow-y-auto max-narrow:max-h-none max-narrow:flex-1 max-narrow:basis-0"
      >
        {featured !== undefined && (
          <section className="flex flex-col gap-4 rounded-xl bg-accent-subtle p-5">
            <h3 className="text-label font-semibold text-accent-text">
              {t('releaseNotes.category.Featured')}
            </h3>
            <ul className="flex flex-col gap-4">
              {areaRuns(featuredShown).map(({ item, heading }, index) => (
                // A release's notes are read whole and their order is fixed by `areaRuns`, so a position is the identity. A bullet under an area
                // already named follows it closely.
                <li
                  key={index}
                  className={cn(
                    'flex flex-col gap-1',
                    item.area !== null && heading === null && '-mt-2',
                  )}
                >
                  {heading !== null && (
                    <p className="text-heading font-semibold text-ink">{heading}</p>
                  )}
                  {item.area !== null && heading === null ? (
                    <VisuallyHidden>{item.area}</VisuallyHidden>
                  ) : null}
                  <div className="text-body text-ink">{renderContent(item.body)}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {turkish && englishRemains ? (
          // What the rest of the window is written in: said where the English begins, once.
          <p lang="tr" className="text-caption text-ink-muted">
            {t('releaseNotes.englishOnly')}
          </p>
        ) : null}
        {rest.map((group) => (
          <section key={group.category} className="flex flex-col">
            <h3 className="flex items-center gap-2 pb-2 text-label font-semibold text-ink">
              <span
                aria-hidden="true"
                className={cn('size-dot rounded-pill', DOT[group.category])}
              />
              {t(`releaseNotes.category.${group.category}`)}
            </h3>
            <ul className="flex flex-col">
              {areaRuns(group.items).map(({ item, heading }, index) => (
                <li
                  key={index}
                  className="flex flex-col gap-1 border-t-hairline border-border-subtle py-3"
                >
                  {heading !== null && (
                    <span className="text-caption font-medium text-ink-muted">{heading}</span>
                  )}
                  {item.area !== null && heading === null ? (
                    <VisuallyHidden>{item.area}</VisuallyHidden>
                  ) : null}
                  <div className="min-w-0 text-body text-ink">
                    {renderContent(readableNote(item.body))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
};
