/**
 * How many accounts wait for approval, on the console's Users entry and, on a phone, where the closed sections are opened
 * from (D-560). Read with who is signed in (`GET /api/me`); a decision made here reads it again at once, and so does
 * coming to another page of the console after the answer has grown old.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Badge } from '../../ui/badge';
import { useSession } from '../session/session';

export const WaitingAccounts = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const waiting = useSession().waitingAccounts ?? 0;
  if (waiting === 0) return null;
  return (
    <Badge tone="waiting" count={waiting} label={t('admin.users.waiting', { count: waiting })} />
  );
};

/** An account that came to wait while the console was open is counted on the next page of it. */
export const useWaitingReadAgain = (section: string): void => {
  const queries = useQueryClient();
  useEffect(() => {
    // `exact`: the other reads under the person's own key are no business of the console.
    void queries.refetchQueries({ queryKey: keys.me, exact: true, stale: true });
  }, [queries, section]);
};
