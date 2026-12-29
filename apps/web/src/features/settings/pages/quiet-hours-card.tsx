/**
 * Quiet hours (D-234), on Notifications: the hours of the week in which nothing interrupts — Deep Work's
 * hold, every week, by itself. Read on the clock of the person's profile, which the card names; with no
 * time zone on the profile it says so and leads there, since an evening means nothing without one.
 *
 * Off, or on with a start, an end and the days it starts on. An end earlier than the start runs past
 * midnight, and the card says so in words. Saved when Save is pressed; what the server refuses is said.
 *
 * Hours chosen and not saved are there again (D-520). No frame tells of a change made elsewhere, so the setting is read anew as
 * the card opens and once more before a save: what differs is said, and nothing is sent until Save is pressed again.
 */
import { MINUTES_PER_DAY, type QuietHours, type QuietHoursSetting } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { begunForm, useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button, buttonStyle } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useQuietHoursSetting } from '../../shell/quiet-hours';
import { useWorkspace } from '../../shell/workspace';
import { useSession } from '../../session/session';
import {
  SaveOutcome,
  SettingsCard,
  SettingsRow,
  cardBodyClasses,
  cardNoticeClasses,
} from '../page';

const EDIT_QUIET_HOURS = begunForm<Pick<QuietHoursSetting, 'quietHours'>>(['quietHours']);

/** What a new window starts as: weekday evenings, 19:00 to 09:00. */
const SUGGESTED: QuietHours = { from: 19 * 60, to: 9 * 60, days: [1, 2, 3, 4, 5] };

/** Monday first, as a week is read where the product is used; the values stay Sunday-based. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const asClock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const fromClock = (text: string): number | null => {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < MINUTES_PER_DAY / 60 && minutes < 60 ? hours * 60 + minutes : null;
};

export const QuietHoursCard = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const setting = useQuietHoursSetting({ anew: true });

  const readFailure = setting.isError ? (
    <div className="flex flex-wrap items-center gap-3 px-6 py-5 max-narrow:px-4">
      <p role="alert" className="min-w-0 flex-1 text-label text-danger-text">
        {t('quietHours.loadFailed')}
      </p>
      <Button
        busy={setting.isFetching}
        onClick={() => {
          void setting.refetch();
        }}
      >
        {t('common.retry')}
      </Button>
    </div>
  ) : null;

  if (setting.data === undefined) {
    return (
      <SettingsCard title={t('quietHours.title')} description={t('quietHours.description')}>
        {readFailure ?? (
          <LoadingStatus label={t('common.loading')} className={cardBodyClasses}>
            <Skeleton />
          </LoadingStatus>
        )}
      </SettingsCard>
    );
  }
  const { timeZone, quietHours } = setting.data;

  if (timeZone === null) {
    return (
      <SettingsCard title={t('quietHours.title')} description={t('quietHours.description')}>
        <SettingsRow label={t('quietHours.needsZone')}>
          <Link
            to="settings"
            params={{ slug: workspace.slug, section: 'profile' }}
            className={buttonStyle('secondary')}
          >
            {t('quietHours.setZone')}
          </Link>
        </SettingsRow>
      </SettingsCard>
    );
  }

  return <QuietHoursForm quietHours={quietHours} timeZone={timeZone} readFailure={readFailure} />;
};

const QuietHoursForm = ({
  quietHours,
  timeZone,
  readFailure,
}: {
  readonly quietHours: QuietHours | null;
  readonly timeZone: string;
  readonly readFailure: React.ReactNode;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { user } = useSession();
  const fromId = useId();
  const toId = useId();
  const timeProblemId = useId();
  const onBox = useRef<HTMLInputElement>(null);
  const begun = useBegunForm(EDIT_QUIET_HOURS, {
    userId: user.id,
    about: user.id,
    now: { quietHours },
  });
  // What is in each time field as typed, until it is a whole time; a field shows the window otherwise.
  const [typed, setTyped] = useState<{ readonly from?: string; readonly to?: string }>({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; words: string } | null>(null);

  const weekdayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }),
    [locale],
  );
  const dayName = (day: number): string =>
    // 2023-01-01 was a Sunday: its week names each day in the reader's language.
    weekdayFormat.format(new Date(Date.UTC(2023, 0, 1 + day)));

  const shown = begun.values.quietHours;
  const changed = begun.changes.quietHours !== undefined;
  const invalidFrom = shown !== null && typed.from !== undefined && fromClock(typed.from) === null;
  const invalidTo = shown !== null && typed.to !== undefined && fromClock(typed.to) === null;
  const invalidTime = invalidFrom || invalidTo;

  const change = (next: QuietHours | null): void => {
    begun.change({ quietHours: next });
    setOutcome(null);
  };

  const save = async (): Promise<void> => {
    if (busy || !changed || invalidTime || shown?.days.length === 0) return;
    setBusy(true);
    setOutcome(null);
    const against = begun.press();
    try {
      const fresh = await client.query({
        queryKey: keys.quietHours,
        queryFn: async ({ signal }) => await api.quietHours(signal),
        staleTime: 0,
      });
      const sending = against(fresh);
      if (sending.unsaid.length > 0) {
        setOutcome({ ok: false, words: t('begun.notSaved') });
        return;
      }
      const kept = await api.setQuietHours({ quietHours: shown });
      client.setQueryData(keys.quietHours, kept);
      sending.saved(['quietHours'], kept);
      setTyped({});
      setOutcome({ ok: true, words: t('quietHours.saved') });
    } catch (failure) {
      setOutcome({ ok: false, words: `${t('quietHours.failed')} ${describe(failure)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard
      title={t('quietHours.title')}
      description={t('quietHours.description')}
      footer={
        <>
          <SaveOutcome outcome={outcome} />
          <Button
            variant="primary"
            busy={busy}
            disabled={!changed || invalidTime || shown?.days.length === 0}
            onClick={() => {
              void save();
            }}
          >
            {t('quietHours.save')}
          </Button>
        </>
      }
    >
      {readFailure}
      <SettingsRow
        label={t('quietHours.on')}
        description={t('quietHours.zone', { timeZone })}
        toggle
      >
        <Checkbox
          ref={onBox}
          aria-label={t('quietHours.on')}
          checked={shown !== null}
          disabled={busy}
          onChange={(event) => {
            setTyped({});
            change(event.target.checked ? SUGGESTED : null);
          }}
        />
      </SettingsRow>
      <BegunNotice
        className={cardNoticeClasses}
        back={begun.back}
        meanwhile={begun.meanwhile.map(() => t('quietHours.title'))}
        onClear={() => {
          begun.clear();
          setTyped({});
          setOutcome(null);
          onBox.current?.focus();
        }}
      />
      {shown !== null && (
        <>
          <SettingsRow
            label={t('quietHours.between')}
            {...(shown.from > shown.to ? { description: t('quietHours.overnight') } : {})}
            // The field column, as other fields have: the times stay put when the problem line appears.
            fill
          >
            <span className="flex w-full flex-wrap items-center gap-2">
              <label htmlFor={fromId} className="text-label text-ink-muted">
                {t('quietHours.from')}
              </label>
              <input
                id={fromId}
                type="time"
                disabled={busy}
                aria-invalid={invalidFrom || undefined}
                aria-describedby={invalidFrom ? timeProblemId : undefined}
                value={typed.from ?? asClock(shown.from)}
                className="h-control rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-3 text-body text-ink aria-invalid:border-danger disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-200 disabled:text-ink-muted max-narrow:h-touch max-narrow:text-title max-narrow:font-normal"
                onChange={(event) => {
                  setTyped({ ...typed, from: event.target.value });
                  const from = fromClock(event.target.value);
                  if (from !== null) change({ ...shown, from });
                }}
              />
              <label htmlFor={toId} className="text-label text-ink-muted">
                {t('quietHours.to')}
              </label>
              <input
                id={toId}
                type="time"
                disabled={busy}
                aria-invalid={invalidTo || undefined}
                aria-describedby={invalidTo ? timeProblemId : undefined}
                value={typed.to ?? asClock(shown.to)}
                className="h-control rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-3 text-body text-ink aria-invalid:border-danger disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-200 disabled:text-ink-muted max-narrow:h-touch max-narrow:text-title max-narrow:font-normal"
                onChange={(event) => {
                  setTyped({ ...typed, to: event.target.value });
                  const to = fromClock(event.target.value);
                  if (to !== null) change({ ...shown, to });
                }}
              />
              {invalidTime && (
                <span
                  id={timeProblemId}
                  role="alert"
                  className="w-full text-caption text-danger-text"
                >
                  {t('quietHours.timeRequired')}
                </span>
              )}
            </span>
          </SettingsRow>
          <SettingsRow label={t('quietHours.days')} wide>
            <span
              className="flex flex-wrap gap-x-4 gap-y-2"
              role="group"
              aria-label={t('quietHours.days')}
            >
              {WEEK.map((day) => (
                <label key={day} className="inline-flex items-center gap-2 text-body text-ink">
                  <Checkbox
                    disabled={busy}
                    checked={shown.days.includes(day)}
                    onChange={(event) => {
                      const days = event.target.checked
                        ? [...shown.days, day].sort()
                        : shown.days.filter((each) => each !== day);
                      change({ ...shown, days });
                    }}
                  />
                  {dayName(day)}
                </label>
              ))}
            </span>
          </SettingsRow>
        </>
      )}
    </SettingsCard>
  );
};
