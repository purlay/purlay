/**
 * Profile (#488, D-131, D-146): who you are to the people you work with. Your handle and avatar are
 * shown, not edited; your name is GitHub's where GitHub made the account, and yours to set otherwise
 * (D-235); your title, status line and time zone are yours.
 *
 * Only what you edit is sent; a field you have not touched shows what the server has, so a change made
 * in another tab appears here and is never sent back over it. A field emptied is cleared. The time
 * zone offers this device's in one press, and the zones this browser knows as you type. A refusal
 * says which field, in words, and keeps what you typed (`UX.md` §8).
 *
 * The status line is its words, an emoji and when it clears itself (D-330), sent together whenever one of them
 * is changed: 30 minutes, an hour, four hours, the end of today or of this week on this device's clock, or never.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useContext, useId, useMemo, useRef, useState } from 'react';
import {
  PROFILE_STATUS_MAX,
  PROFILE_TITLE_MAX,
  type MeResponse,
  type Profile,
  type UpdateProfileRequest,
} from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { families, keys } from '../../../data/keys';
import { profileTimeZoneChanged } from '../../../data/cache';
import { useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { statusLineAt, untilText } from '../../../lib/status-line';
import { Avatar } from '../../../ui/avatar';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Select } from '../../../ui/select';
import { RealtimePortsContext } from '../../../realtime/realtime-provider';
import { systemClock } from '../../../system-clock';
import { STATUS_CLEARS } from './status-clears';
import { useSession } from '../../session/session';
import {
  SaveOutcome,
  SettingsCard,
  SettingsPage,
  SettingsRow,
  SettingsTextRow,
  cardNoticeClasses,
} from '../page';
import { NameRow } from './name-row';
import {
  changedByOthers,
  EDIT_PROFILE,
  PROFILE_FIELDS,
  profileFieldsAt,
  profileRequestOf,
  type ProfileFields,
} from './profile-form';
import { CompanySessionNotice } from './company-parts';

/** The zones this browser can format in, for the field's suggestions; none where it cannot say. */
const zonesHere = (): readonly string[] =>
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

/** Each field as its own label says it. */
const LABELS = {
  title: 'profile.titleLabel',
  timeZone: 'profile.zoneLabel',
  status: 'profile.statusLabel',
  statusEmoji: 'profile.emojiLabel',
  clear: 'profile.clearLabel',
} as const satisfies Readonly<Record<keyof ProfileFields, string>>;
/** What a refusal of each field is said as. */
const REFUSED = {
  title: 'profile.wordsInvalid',
  status: 'profile.wordsInvalid',
  timeZone: 'profile.zoneInvalid',
  statusEmoji: 'profile.emojiInvalid',
  statusUntil: 'profile.clearInvalid',
} as const;
type Refused = keyof typeof REFUSED;

export const ProfilePage = (): React.JSX.Element => {
  const { companyWorkspaceId } = useSession();
  return companyWorkspaceId === undefined ? <IndependentProfilePage /> : <CompanyProfilePage />;
};

const CompanyProfilePage = (): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  return (
    <SettingsPage
      title={t('settings.profile.title')}
      description={t('settings.profile.description')}
    >
      <CompanySessionNotice />
      <SettingsCard>
        <SettingsRow label={t('profile.nameLabel')}>
          <span className="text-body text-ink">{user.displayName}</span>
        </SettingsRow>
      </SettingsCard>
    </SettingsPage>
  );
};

const IndependentProfilePage = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const formId = useId();
  const zonesId = useId();
  // What this device would fill in: shown as the empty field's placeholder, and what the button writes.
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { user, profile, nameFromGitHub } = useSession();
  // Each field the server refused, with what to say; `form` for what names no field.
  const [problems, setProblems] = useState<Partial<Record<Refused | 'form', string>>>({});
  const zones = useMemo(zonesHere, []);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const clock = useContext(RealtimePortsContext).clock ?? systemClock;
  // This render's instant, on the page's clock: what "today" and a past end are judged by.
  const minute = clock.now().getTime();
  const keptUntil = statusLineAt(profile, minute)?.until ?? null;
  const stored = profileFieldsAt(profile, minute);
  // The session is kept fresh by its own frames, so what is saved now is always at hand.
  const begun = useBegunForm(EDIT_PROFILE, { userId: user.id, about: user.id, now: stored });
  const { values } = begun;
  const titleField = useRef<HTMLInputElement>(null);
  const wantedAt = (instant: number): UpdateProfileRequest =>
    profileRequestOf(values, stored, { profile, minute: instant, zone: format });
  const changed = Object.keys(wantedAt(minute)).length > 0;
  const busy = state === 'busy';

  const edit = (patch: Partial<ProfileFields>): void => {
    begun.change(patch);
    setState('idle');
  };

  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (busy || !changed) return;
    setState('busy');
    setProblems({});
    const sending = begun.press()(stored);
    let saved: Profile;
    try {
      // The end is worked out as Save is pressed, not when the choice was made.
      saved = await api.updateProfile(wantedAt(clock.now().getTime()));
    } catch (failure) {
      setState('idle');
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        const refused = (Object.keys(REFUSED) as Refused[]).filter(
          (field) => field in failure.fields,
        );
        setProblems(
          refused.length === 0
            ? { form: `${t('profile.saveFailed')} ${describe(failure)}` }
            : Object.fromEntries(refused.map((field) => [field, t(REFUSED[field])])),
        );
      } else {
        setProblems({ form: `${t('profile.saveFailed')} ${describe(failure)}` });
      }
      return;
    }
    // The answer is the profile as it now is: drawn at once, not after `/api/me` is read again.
    client.setQueryData<MeResponse>(keys.me, (me) =>
      me === undefined ? me : { ...me, profile: saved },
    );
    if (saved.timeZone !== profile.timeZone) profileTimeZoneChanged(client, saved.timeZone);
    sending.saved(PROFILE_FIELDS, profileFieldsAt(saved, minute));
    setState('saved');
    // Wherever you are a member, your profile is read again — as the frame tells the others to.
    void client.invalidateQueries({ queryKey: families.members });
  };

  const errorOf = (field: Refused): { error: string } | Record<string, never> => {
    const message = problems[field];
    return message === undefined ? {} : { error: message };
  };

  const outcome =
    problems.form !== undefined
      ? { ok: false, words: problems.form }
      : state === 'saved'
        ? { ok: true, words: t('profile.saved') }
        : null;

  return (
    <SettingsPage
      title={t('settings.profile.title')}
      description={t('settings.profile.description')}
    >
      <SettingsCard
        title={t('settings.profile.identity')}
        description={t(
          nameFromGitHub ? 'settings.profile.identityHint' : 'settings.profile.identityHintOwn',
        )}
      >
        <SettingsRow label={t('settings.profile.who')}>
          <div className="flex min-w-0 items-center gap-3">
            <Avatar size="lg" name={user.displayName} username={user.username} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-label text-ink">{user.displayName}</span>
              <span className="truncate font-mono text-caption text-ink-muted">
                @{user.username}
              </span>
            </span>
          </div>
        </SettingsRow>
        {!nameFromGitHub && <NameRow />}
      </SettingsCard>

      <form
        id={formId}
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <SettingsCard
          title={t('settings.profile.about')}
          description={t('settings.profile.aboutHint')}
          footer={
            <>
              <SaveOutcome outcome={outcome} />
              <Button type="submit" variant="primary" busy={busy} disabled={!changed}>
                {t('profile.save')}
              </Button>
            </>
          }
        >
          <SettingsTextRow
            readOnly={busy}
            ref={titleField}
            label={t('profile.titleLabel')}
            hint={t('profile.titleHint')}
            value={values.title}
            maxLength={PROFILE_TITLE_MAX}
            autoComplete="organization-title"
            {...errorOf('title')}
            onChange={(event) => {
              edit({ title: event.target.value });
            }}
          />
          <BegunNotice
            className={cardNoticeClasses}
            back={begun.back}
            meanwhile={changedByOthers(begun.meanwhile, profile, minute).map((name) =>
              t(LABELS[name]),
            )}
            onClear={() => {
              begun.clear();
              setProblems({});
              titleField.current?.focus();
            }}
          />
          <SettingsTextRow
            readOnly={busy}
            label={t('profile.statusLabel')}
            hint={t('profile.statusHint')}
            value={values.status}
            maxLength={PROFILE_STATUS_MAX}
            autoComplete="off"
            {...errorOf('status')}
            onChange={(event) => {
              edit({ status: event.target.value });
            }}
          />
          <SettingsTextRow
            readOnly={busy}
            label={t('profile.emojiLabel')}
            hint={t('profile.emojiHint')}
            value={values.statusEmoji}
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            {...errorOf('statusEmoji')}
            onChange={(event) => {
              edit({ statusEmoji: event.target.value });
            }}
          />
          <SettingsRow
            label={t('profile.clearLabel')}
            description={problems.statusUntil ?? t('profile.clearHint')}
            fill
          >
            <Select
              aria-label={t('profile.clearLabel')}
              disabled={busy}
              value={values.clear}
              className="w-full"
              onChange={(event) => {
                const value = event.target.value;
                const chosen = value === 'keep' ? 'keep' : STATUS_CLEARS.find((c) => c === value);
                if (chosen !== undefined) edit({ clear: chosen });
              }}
            >
              {keptUntil !== null && (
                <option value="keep">
                  {t('profile.statusUntil', { time: untilText(keptUntil, minute, format) })}
                </option>
              )}
              {STATUS_CLEARS.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`profile.clear.${choice}`)}
                </option>
              ))}
            </Select>
          </SettingsRow>
          <SettingsTextRow
            readOnly={busy}
            label={t('profile.zoneLabel')}
            hint={
              values.timeZone.trim() === ''
                ? `${t('profile.zoneHint')} ${t('profile.zoneNone')}`
                : t('profile.zoneHint')
            }
            value={values.timeZone}
            placeholder={t('settings.timeZone.unset')}
            list={zonesId}
            autoComplete="off"
            spellCheck={false}
            {...errorOf('timeZone')}
            onChange={(event) => {
              edit({ timeZone: event.target.value });
            }}
            after={
              <Button
                disabled={busy}
                onClick={() => {
                  edit({ timeZone: deviceZone });
                }}
              >
                {t('profile.zoneHere')}
              </Button>
            }
          />
          <datalist id={zonesId}>
            {zones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </SettingsCard>
      </form>
    </SettingsPage>
  );
};
