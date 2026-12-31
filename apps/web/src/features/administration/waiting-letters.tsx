/**
 * Whether this administrator is mailed that accounts wait for approval (D-559), over the accounts: one choice, theirs alone,
 * changed at once and put back where the server refuses. Drawn only where accounts wait at all; where the server sends no
 * mail, or none to them, it says so instead, since a box that does nothing is worse than none. Its failure to load leaves it out: the page is
 * for the accounts, which say their own.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Checkbox } from '../../ui/checkbox';
import { SettingsCard } from '../settings/page';
import { ChangeFailure } from '../settings/server-parts';
import { useAdministrationClient } from './context';

export const WaitingLetters = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const id = useId();
  // What was just chosen, shown until the server's answer takes its place.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const { data } = useQuery({
    queryKey: keys.serverWaitingLetters,
    queryFn: async ({ signal }) => await client.waitingLetters(signal),
    retry: false,
  });
  if (data?.applies !== true) return null;
  if (!data.sendsMail || !data.addressVerified)
    return (
      <SettingsCard>
        <p className="px-6 py-4 text-label font-normal text-ink-muted max-narrow:px-4">
          {t(data.sendsMail ? 'admin.waitingLetters.unverified' : 'admin.waitingLetters.noMail')}
        </p>
      </SettingsCard>
    );
  const change = async (on: boolean): Promise<void> => {
    if (chosen !== null) return;
    setChosen(on);
    setFailure(null);
    try {
      await queries.cancelQueries({ queryKey: keys.serverWaitingLetters });
      queries.setQueryData(keys.serverWaitingLetters, await client.setWaitingLetters(on));
    } catch (error) {
      setFailure(error);
    } finally {
      setChosen(null);
    }
  };
  return (
    <SettingsCard>
      <div className="flex flex-col gap-3 px-6 py-4 max-narrow:px-4">
        <div className="flex items-start gap-3">
          <Checkbox
            id={id}
            checked={chosen ?? data.on}
            aria-busy={chosen !== null || undefined}
            aria-describedby={`${id}-body`}
            onChange={(event) => {
              void change(event.target.checked);
            }}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id} className="cursor-pointer text-label text-ink">
              {t('admin.waitingLetters')}
            </label>
            <p id={`${id}-body`} className="text-label font-normal text-ink-muted">
              {t('admin.waitingLetters.body')}
            </p>
          </div>
        </div>
        {failure !== null && <ChangeFailure failure={failure} />}
      </div>
    </SettingsCard>
  );
};
