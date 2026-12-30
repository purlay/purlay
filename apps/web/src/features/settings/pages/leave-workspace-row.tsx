/**
 * *Leave <workspace>* (D-152), a row of Sessions & account's danger card: it asks first, and the last owner is told to hand
 * the workspace on. Drawn only inside a workspace; an account that is in none has none to leave.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { useRuns } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { SettingsRow } from '../page';

export const LeaveWorkspaceRow = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRuns('chat');
  const leaveHint = t(chat ? 'settings.account.leaveHint' : 'settings.account.leaveHint.noChat');
  const [leavingAsk, setLeavingAsk] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveProblem, setLeaveProblem] = useState<string | null>(null);
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();

  const leaveWorkspace = async (): Promise<void> => {
    setLeaving(true);
    setLeaveProblem(null);
    try {
      await api.leaveWorkspace(workspace.id);
    } catch (failure) {
      setLeaving(false);
      setLeaveProblem(
        isApiError(failure) && failure.code === 'LAST_OWNER'
          ? t('settings.account.leaveLastOwner')
          : `${t('settings.account.leaveFailed')} ${describe(failure)}`,
      );
      return;
    }
    // Out: the memberships are read again, and the front door takes them to what is left.
    setLeavingAsk(false);
    await client.invalidateQueries({ queryKey: keys.me });
    navigate(href('home'), { replace: true });
  };
  return (
    <>
      <SettingsRow
        label={t('settings.account.leave', { workspace: workspace.name })}
        description={leaveProblem ?? leaveHint}
      >
        <Button
          variant="dangerQuiet"
          // Under the words on a phone, a fill-less button's words line up with them, not its edge.
          className="max-narrow:-ml-3"
          glyph="sign-out"
          onClick={() => {
            setLeaveProblem(null);
            setLeavingAsk(true);
          }}
        >
          {t('settings.account.leaveEntry')}
        </Button>
      </SettingsRow>
      <Dialog
        open={leavingAsk}
        onOpenChange={(next) => {
          if (!leaving) setLeavingAsk(next);
        }}
        title={t('settings.account.leaveTitle', { workspace: workspace.name })}
        description={leaveHint}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              disabled={leaving}
              onClick={() => {
                setLeavingAsk(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              glyph="sign-out"
              busy={leaving}
              onClick={() => {
                void leaveWorkspace();
              }}
            >
              {t('settings.account.leaveConfirm', { workspace: workspace.name })}
            </Button>
          </>
        }
      >
        {leaveProblem !== null && (
          <p role="alert" className="text-label text-danger-text">
            {leaveProblem}
          </p>
        )}
      </Dialog>
    </>
  );
};
