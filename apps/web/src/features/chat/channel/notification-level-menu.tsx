/**
 * What the person is told about in this channel (D-107), from its header: every message, what is
 * addressed to them (the default), or nothing — for good, or muted for a while (D-329). Only a member
 * has a level; somebody who can see a channel without being in it is told nothing here and is offered
 * nothing.
 *
 * Painted before the server answers (CONTRIBUTING §1.9): the bell is the chosen level at once, and a
 * refusal puts the one it had back and says why. A mute for a while says until when, and ends by
 * itself: the server holds the end, and the list is read again at that instant (`sidebar/level-ends.tsx`).
 */
import type { Channel, NotificationLevel } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { Icon, type GlyphName } from '../../../components/icon';
import { useApi } from '../../../data/api-provider';
import { channelLevelChanged } from '../../../data/cache';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { untilText } from '../../../lib/status-line';
import { IconButton } from '../../../ui/icon-button';
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
} from '../../../ui/menu';
import { useToast } from '../../../ui/toast';
import { useFeedPorts } from './feed-ports';
import { MUTE_CHOICES, muteEnd } from './mute-presets';

export const LEVELS: readonly NotificationLevel[] = ['all', 'mentions', 'none'];

const levelOf = (value: string): NotificationLevel | undefined =>
  LEVELS.find((level) => level === value);

/** Until when a level chosen for a while lasts, or null for good — an older server sends nothing. */
const untilOf = (channel: Channel): string | null => channel.notificationLevelUntil ?? null;

/**
 * Choosing a level, for the header's menu and the channel's details alike: for good, or until an
 * instant (D-329). Painted at once, put back and said in a toast when the server refuses.
 */
export const useChooseLevel = (
  channel: Channel | undefined,
): ((level: NotificationLevel, until?: string) => void) => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const current = channel?.notificationLevel ?? null;
  const currentUntil = channel === undefined ? null : untilOf(channel);
  return (level, until) => {
    if (channel === undefined || current === null) return;
    // The level already in force for good is nothing to send; the same level chosen for good ends a mute for a while.
    if (level === current && until === undefined && currentUntil === null) return;
    channelLevelChanged(client, channel.id, level, until ?? null);
    api.setNotificationLevel(channel.id, level, until).catch((failure: unknown) => {
      channelLevelChanged(client, channel.id, current, currentUntil);
      show({ message: `${t('level.failed')} ${describe(failure)}` });
    });
  };
};

/** The level in force, as the bell, the menu's item and the header's mark all draw and say it. */
const useLevelSaid = (
  channel: Channel,
): { readonly glyph: GlyphName; readonly words: string; readonly ends: string | null } | null => {
  const { t, format } = useI18n();
  const { clock } = useFeedPorts();
  const current = channel.notificationLevel;
  if (current === null) return null;
  const until = untilOf(channel);
  const ends = until === null ? null : untilText(until, clock.now().getTime(), format);
  const level = t(`level.${current}.short`);
  return {
    // Each level its own bell, so what a channel tells is seen without opening the menu (UX §2).
    glyph: current === 'none' ? 'deep-work' : current === 'all' ? 'notify-all' : 'notifications',
    words:
      ends === null ? t('level.button', { level }) : t('level.buttonUntil', { level, time: ends }),
    ends,
  };
};

/** The three levels, and until when the one in force lasts. */
const LevelChoices = ({
  channel,
  ends,
}: {
  readonly channel: Channel;
  readonly ends: string | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const choose = useChooseLevel(channel);
  const current = channel.notificationLevel ?? 'mentions';
  return (
    <>
      <MenuLabel>{t('level.label')}</MenuLabel>
      <MenuRadioGroup
        value={current}
        onValueChange={(value) => {
          const level = levelOf(value);
          if (level !== undefined) choose(level);
        }}
      >
        {LEVELS.map((level) => (
          <MenuRadioItem key={level} value={level}>
            {t(`level.${level}`)}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      <MenuSeparator />
      {ends === null ? null : (
        <MenuLabel>
          {current === 'none'
            ? t('level.mutedUntil', { time: ends })
            : t('level.until', { level: t(`level.${current}`), time: ends })}
        </MenuLabel>
      )}
    </>
  );
};

/** Muting for a while, each with its clock time. */
const MuteChoices = ({ channel }: { readonly channel: Channel }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { clock } = useFeedPorts();
  const choose = useChooseLevel(channel);
  const now = clock.now();
  return (
    <>
      {MUTE_CHOICES.map((choice) => (
        <MenuItem
          key={choice}
          onSelect={() => {
            // Worked out again as it is chosen: the menu may have stayed open a while.
            choose('none', muteEnd(choice, clock.now(), format));
          }}
        >
          {choice === 'tomorrow'
            ? t('level.mute.tomorrow')
            : t(`level.mute.${choice}`, {
                time: format.inputValue(muteEnd(choice, now, format)).slice(-5),
              })}
        </MenuItem>
      ))}
    </>
  );
};

/** The bell of a wide header. */
export const NotificationLevelMenu = ({
  channel,
  className,
}: {
  readonly channel: Channel;
  readonly className?: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const said = useLevelSaid(channel);
  if (said === null) return null;
  return (
    <Menu
      align="end"
      trigger={<IconButton label={said.words} glyph={said.glyph} className={className} />}
    >
      <LevelChoices channel={channel} ends={said.ends} />
      <MenuSub glyph="deep-work" label={t('level.muteFor')}>
        <MuteChoices channel={channel} />
      </MenuSub>
    </Menu>
  );
};

/** The same in a narrow header's one menu (D-500): an item saying the level, and all its choices in one submenu, never a third menu. */
export const NotificationLevelItem = ({
  channel,
}: {
  readonly channel: Channel;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const said = useLevelSaid(channel);
  if (said === null) return null;
  return (
    <MenuSub glyph={said.glyph} label={said.words}>
      <LevelChoices channel={channel} ends={said.ends} />
      <MenuLabel>{t('level.muteHeading')}</MenuLabel>
      <MuteChoices channel={channel} />
    </MenuSub>
  );
};

/** Beside a narrow header's name, where no bell is drawn: this channel tells nothing, for good or for a while (D-500). */
export const MutedMark = ({ channel }: { readonly channel: Channel }): React.JSX.Element | null => {
  const said = useLevelSaid(channel);
  if (said === null || channel.notificationLevel !== 'none') return null;
  return (
    <span className="hidden shrink-0 text-ink-muted max-narrow:inline-flex">
      <Icon name={said.glyph} label={said.words} />
    </span>
  );
};
