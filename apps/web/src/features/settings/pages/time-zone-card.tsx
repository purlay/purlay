/**
 * The workspace's time zone (D-375, amended 2026-12-04), an owner's or an admin's: the day a project's change is recorded on and
 * a finish is counted late by. Typed as an IANA name with this browser's zones offered, or this device's in one press; empty
 * clears it. The server's answer, spelled as it spells the zone, goes into the session, so every Projects screen in this tab
 * reads its days in it at once, and every other member hears `WORKSPACE_UPDATED`. A refusal stays under the field with what was
 * typed; a name the browser cannot read as a zone is refused before it is sent.
 */
import { useQueryClient } from '@tanstack/react-query';
import { canonicalTimeZone, type MeResponse } from '@purlay/types';
import { useId, useMemo, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { SaveOutcome, SettingsCard, SettingsTextRow } from '../page';

/** The zones this browser can format in, for the field's suggestions; none where it cannot say. */
const zonesHere = (): readonly string[] =>
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

export const TimeZoneCard = ({
  workspaceId,
  timeZone,
}: {
  readonly workspaceId: string;
  readonly timeZone: string | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const zonesId = useId();
  const zones = useMemo(zonesHere, []);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // What was typed; until something is, the field shows the zone as it is now, so a change in another tab appears here.
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ ok: boolean; words: string } | null>(null);
  const shown = typed ?? timeZone ?? '';
  const wanted = shown.trim() === '' ? null : shown.trim();
  const changed = wanted !== timeZone;

  const edit = (value: string): void => {
    setTyped(value);
    setProblem(null);
    setOutcome(null);
  };

  const save = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (busy || !changed) return;
    // A name this browser cannot read as a zone ("Pago") is refused here, before a round trip says the same.
    if (wanted !== null && canonicalTimeZone(wanted) === null) {
      setProblem(t('settings.timeZone.invalid'));
      return;
    }
    const who = client.getQueryData<MeResponse>(keys.me)?.user.id;
    setBusy(true);
    setProblem(null);
    setOutcome(null);
    try {
      const saved = await api.setWorkspaceTimeZone(workspaceId, wanted);
      client.setQueryData<MeResponse>(keys.me, (session) =>
        session === undefined || session.user.id !== who
          ? session
          : {
              ...session,
              memberships: session.memberships.map((member) =>
                member.workspace.id === workspaceId
                  ? {
                      ...member,
                      timeZone: saved.timeZone,
                      // The zone the days are now read in, as the server resolved it; the session's own read follows.
                      ...(saved.effectiveTimeZone === undefined
                        ? {}
                        : { effectiveTimeZone: saved.effectiveTimeZone }),
                    }
                  : member,
              ),
            },
      );
      void client.invalidateQueries({ queryKey: keys.me });
      setTyped(null);
      setOutcome({ ok: true, words: t('profile.saved') });
    } catch (failure) {
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED')
        setProblem(t('settings.timeZone.invalid'));
      else
        setOutcome({ ok: false, words: `${t('settings.timeZone.failed')} ${describe(failure)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <SettingsCard
        title={t('settings.timeZone.title')}
        footer={
          <>
            <SaveOutcome outcome={outcome} />
            <Button type="submit" variant="primary" busy={busy} disabled={!changed}>
              {t('settings.timeZone.save')}
            </Button>
          </>
        }
      >
        <SettingsTextRow
          readOnly={busy}
          label={t('settings.timeZone.label')}
          hint={t('settings.timeZone.hint')}
          value={shown}
          placeholder={t('settings.timeZone.unset')}
          list={zonesId}
          autoComplete="off"
          spellCheck={false}
          {...(problem === null ? {} : { error: problem })}
          onChange={(event) => {
            edit(event.target.value);
          }}
          after={
            <Button
              disabled={busy}
              onClick={() => {
                edit(deviceZone);
              }}
            >
              {t('settings.timeZone.here')}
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
  );
};
