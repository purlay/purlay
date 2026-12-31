/** A band's + (D-542): the line for a new item that starts with what the band stands for, under the band's head and held with it. */
import { memo, useRef } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkIconButton } from '../parts/work-button';
import { AddCard, type CardTakes } from './board-add-card';
import { livelyIconClasses } from './lively-icon';
import type { ProjectWork } from './project-views';

/** Drawn again only for what it takes itself: every band is, as one is folded or the Board scrolled. */
export const BandAdd = memo(function BandAdd({
  work,
  title,
  takes,
  adding,
  onAdding,
  onMade,
}: {
  readonly work: ProjectWork;
  /** The band's name. */
  readonly title: string;
  readonly takes: CardTakes;
  readonly adding: boolean;
  readonly onAdding: (adding: boolean) => void;
  readonly onMade: (item: WorkItem) => Promise<void>;
}): React.JSX.Element {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLDivElement>(null);
  return (
    <>
      <WorkIconButton
        ref={button}
        data-band-add=""
        glyph="plus"
        size="sm"
        press="trail"
        className={livelyIconClasses}
        label={t('projects.board.across.addTo', { group: title })}
        aria-expanded={adding}
        onClick={() => {
          onAdding(true);
        }}
      />
      {!adding ? null : (
        <div
          ref={line}
          className="absolute top-full left-0 z-raised w-board-column-max max-w-full rounded-2 bg-table-surface p-2 shadow-work-card ring-1 ring-edge-container"
        >
          <AddCard
            work={work}
            takes={takes}
            onMade={onMade}
            onDone={() => {
              // Ended from inside it, the focus goes back to what opened it; it stays where the person has gone.
              if (line.current?.contains(document.activeElement) === true) button.current?.focus();
              onAdding(false);
            }}
          />
        </div>
      )}
    </>
  );
});
