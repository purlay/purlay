/**
 * The header's ways to the panels beside the conversation (D-129, D-130), and on a narrow window
 * the channel's star with them (D-132), how it notifies and adding people to it (D-500).
 *
 * On a wide window each is its own button, pressed while its panel is open. On a narrow one a
 * phone's width cannot give a button to each and keep the channel's name readable, so they are one
 * menu instead (`UX.md` §2), as a wide head too narrow for the name does (D-500). Either way the control carries `data-panel-toggle`, and closing a panel
 * puts focus back on whichever is on screen.
 */
import { useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useNarrow } from '../../shell/narrow';
import { IconButton } from '../../../ui/icon-button';
import { Menu, MenuItem, MenuSeparator } from '../../../ui/menu';
import { PINS_PANEL_ID } from '../pins/pins-panel';
import { INCIDENT_PANEL_ID } from '../incidents/panel-id';
import { FILES_PANEL_ID } from './files-panel';
import { useSidePanel } from './side-panel';
import { useStar } from './star-toggle';
import { useFoldFocus } from './use-tight-head';
import { NotificationLevelItem } from './notification-level-menu';
import type { Channel } from '@purlay/types';

/** A panel's button while its panel is open: pressed, as a toolbar's toggle is. */
const toggleClasses = 'aria-pressed:bg-surface-200 aria-pressed:text-ink max-narrow:hidden';

/** The panels' buttons on a wide head; folded away, not taken away, so that what held the focus is still known. */
const PanelToggles = ({
  direct,
  folded,
}: {
  readonly direct: boolean;
  readonly folded: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const side = useSidePanel();
  const filesOpen = side.panel === 'files';
  const pinsOpen = side.panel === 'pins';
  const incidentOpen = side.panel === 'incident';
  return (
    <div className={folded ? 'hidden' : 'contents'} data-folded={folded ? '' : undefined}>
      <IconButton
        data-folds=""
        label={t(direct ? 'files.openConversation' : 'files.open')}
        glyph="file"
        data-panel-toggle="files"
        className={toggleClasses}
        aria-pressed={filesOpen}
        aria-controls={filesOpen ? FILES_PANEL_ID : undefined}
        onClick={() => {
          if (filesOpen) side.close();
          else side.open('files');
        }}
      />
      <IconButton
        data-folds=""
        label={t('pins.open')}
        glyph="pin"
        data-panel-toggle="pins"
        className={toggleClasses}
        aria-pressed={pinsOpen}
        aria-controls={pinsOpen ? PINS_PANEL_ID : undefined}
        onClick={() => {
          if (pinsOpen) side.close();
          else side.open('pins');
        }}
      />
      {/* A conversation has no incident (D-137 §1). */}
      {!direct && (
        <IconButton
          data-folds=""
          label={t('incident.open')}
          glyph="warning"
          data-panel-toggle="incident"
          className={toggleClasses}
          aria-pressed={incidentOpen}
          aria-controls={incidentOpen ? INCIDENT_PANEL_ID : undefined}
          onClick={() => {
            if (incidentOpen) side.close();
            else side.open('incident');
          }}
        />
      )}
    </div>
  );
};

export const PanelControls = ({
  direct,
  channel,
  folded,
  onAddPeople,
}: {
  readonly direct: boolean;
  readonly channel: Channel;
  /** A wide head too narrow for the name: the panels and Add people are in the menu, as on a phone (D-500). */
  readonly folded: boolean;
  /** Opens Add people; null where nobody can be added by this person. */
  readonly onAddPeople: (() => void) | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const side = useSidePanel();
  // A star is a channel's, never a conversation's (D-132).
  const star = useStar(channel);
  const setStar = direct ? null : star;
  const filesOpen = side.panel === 'files';
  const pinsOpen = side.panel === 'pins';
  const incidentOpen = side.panel === 'incident';
  const filesLabel = t(direct ? 'files.openConversation' : 'files.open');
  // A panel chosen from the menu opens once the menu has closed, and takes focus itself: opened
  // while the menu still held focus, the menu took it back, then handed it to its trigger — which
  // the panel covers on a narrow window — and Esc reached nothing.
  const chosen = useRef<'files' | 'pins' | 'incident' | 'people' | null>(null);
  const choose = (panel: 'files' | 'pins' | 'incident' | 'people'): void => {
    chosen.current = panel;
  };
  const more = useRef<HTMLDivElement>(null);
  const giveBack = useFoldFocus(folded, side.panel, more);
  // A window dragged wider takes the menu's button away: an open menu closes with it.
  const narrow = useNarrow();
  return (
    <>
      <PanelToggles direct={direct} folded={folded} />
      <div ref={more} className={folded ? 'flex' : 'hidden max-narrow:flex'}>
        <Menu
          align="end"
          gone={!folded && !narrow}
          returnFocus={(gone) => {
            const panel = chosen.current;
            chosen.current = null;
            if (panel === null) {
              if (!gone) return true;
              giveBack();
              return false;
            }
            // A dialog gives the focus back to what had it as it opened: this menu's button, first.
            if (panel === 'people') {
              onAddPeople?.();
              return true;
            }
            // Chosen while open, it closes, and the focus stays on the menu.
            if (side.panel === panel) {
              side.close();
              return true;
            }
            side.open(panel);
            return false;
          }}
          trigger={
            <IconButton
              label={t('panels.menu')}
              glyph="more"
              data-panel-toggle={direct ? 'files pins' : 'files pins incident'}
            />
          }
        >
          <MenuItem
            glyph="file"
            current={filesOpen}
            onSelect={() => {
              choose('files');
            }}
          >
            {filesLabel}
          </MenuItem>
          <MenuItem
            glyph="pin"
            current={pinsOpen}
            onSelect={() => {
              choose('pins');
            }}
          >
            {t('pins.open')}
          </MenuItem>
          {!direct && (
            <MenuItem
              glyph="warning"
              current={incidentOpen}
              onSelect={() => {
                choose('incident');
              }}
            >
              {t('incident.open')}
            </MenuItem>
          )}
          {/* A wide head keeps the star beside the name and the bell: folded, its menu repeats neither. */}
          {!folded && setStar !== null && (
            <MenuItem
              glyph="star"
              onSelect={() => {
                setStar(!channel.starred);
              }}
            >
              {t(channel.starred ? 'star.unstar' : 'star.label')}
            </MenuItem>
          )}
          {((!folded && channel.notificationLevel !== null) || onAddPeople !== null) && (
            <MenuSeparator />
          )}
          {!folded && <NotificationLevelItem channel={channel} />}
          {onAddPeople !== null && (
            <MenuItem
              glyph="add"
              onSelect={() => {
                choose('people');
              }}
            >
              {t('people.add')}
            </MenuItem>
          )}
        </Menu>
      </div>
    </>
  );
};
