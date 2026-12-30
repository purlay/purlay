/**
 * My work's lists (D-532): Assigned, Made by me, Following, each an address of its own, so Back returns to the one before and
 * each opens in a tab of its own; and over the last two, the open items or the done.
 */
import type { MyWorkList, WorkItemState } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link, useRoute } from '../../../router/router-provider';
import { PageTabs } from '../../../ui/page-tabs';
import { usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { mineListsFor, mineSearch, type MineList } from './mine-address';

const GLYPH: Readonly<Record<MineList, WorkGlyphName>> = {
  assigned: 'user',
  made: 'edit',
  following: 'eye',
};

const STATES: readonly WorkItemState[] = ['open', 'done'];

export const MineTabs = ({
  list,
  guest,
}: {
  readonly list: MineList;
  readonly guest: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <div className="mt-5">
      <PageTabs
        label={t('projects.mine.lists')}
        value={list}
        choices={mineListsFor(guest).map((each) => ({
          value: each,
          label: t(`projects.mine.lists.${each}`),
          glyph: <WorkGlyph name={GLYPH[each]} size="sm" />,
        }))}
        link={(each, given) => (
          <Link
            {...given}
            to="projectsMine"
            params={{ slug: workspace.slug }}
            search={mineSearch({ list: each, state: 'open' })}
          />
        )}
      />
    </div>
  );
};

/** Over a list: its open items or its done ones, and on a phone the person's reminders, as over the assigned work. */
export const MineListTools = ({
  list,
  state,
  onReminders,
}: {
  readonly list: MyWorkList;
  readonly state: WorkItemState;
  readonly onReminders: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { pathname, navigate } = useRoute();
  const phone = usePhone();
  return (
    <div className="mt-4 flex items-center justify-between gap-2">
      <SegmentTrack chosen={state} role="group" aria-label={t('projects.mine.lists.which')}>
        {STATES.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={each === state}
            onClick={() => {
              // A way to look at the same list, not a place: Back leaves the list.
              navigate(`${pathname}?${mineSearch({ list, state: each })}`, { replace: true });
            }}
            className={segmentLook(each === state, 'control', 'touch')}
          >
            {t(`projects.mine.lists.${each}`)}
          </button>
        ))}
      </SegmentTrack>
      {phone ? (
        <WorkIconButton
          glyph="reminder"
          label={t('projects.itemReminders.mine.open')}
          className="border-hairline border-button-edge bg-table-surface shadow-control"
          onClick={onReminders}
        />
      ) : null}
    </div>
  );
};
