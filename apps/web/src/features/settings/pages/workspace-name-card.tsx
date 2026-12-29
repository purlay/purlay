/**
 * The workspace's name and its address, on General (D-124, D-146). The address, the slug in every link already pasted, is shown,
 * copied in one press, and does not change with the name, so the card says so rather than leaving somebody to find out.
 *
 * Saved, the name is everywhere in this tab at once (the server's answer goes into the session), and every other tab of every
 * member hears `WORKSPACE_UPDATED` and reads it again. What the server refuses comes back under the field, and what was typed
 * stays for a retry; left without saving, it is there again (D-520). Its place is keyed by the workspace.
 */
import { WORKSPACE_NAME_MAX, type Workspace } from '@purlay/types';
import { useRef, useState } from 'react';
import { useActions } from '../../../data/actions-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { begunForm, useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { useCopier } from '../../content/content-ports';
import { useSession } from '../../session/session';
import {
  SaveOutcome,
  SettingsCard,
  SettingsRow,
  SettingsTextRow,
  cardNoticeClasses,
} from '../page';

const EDIT_WORKSPACE_NAME = begunForm<{ readonly name: string }>(['name']);

export const WorkspaceNameCard = ({
  workspace,
}: {
  readonly workspace: Pick<Workspace, 'id' | 'name' | 'slug'>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const copyText = useCopier();
  const { user } = useSession();
  const { renameWorkspace } = useActions();
  const saved = { name: workspace.name };
  // Until something is typed the field shows the name as it is now, so a rename in another tab appears here.
  const begun = useBegunForm(EDIT_WORKSPACE_NAME, {
    userId: user.id,
    about: workspace.id,
    now: saved,
  });
  const field = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const wanted = begun.values.name.trim();
  const changed = wanted !== workspace.name;
  const address = `${window.location.origin}${href('workspace', { slug: workspace.slug })}`;

  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (state === 'busy' || !changed) return;
    if (wanted === '') {
      setProblem(t('workspace.settings.empty'));
      return;
    }
    setState('busy');
    setProblem(null);
    const sending = begun.press()(saved);
    try {
      const renamed = await renameWorkspace(workspace.id, wanted);
      sending.saved(['name'], { name: renamed.name });
      setState('saved');
    } catch (failure) {
      setState('idle');
      setProblem(
        isApiError(failure) && failure.code === 'VALIDATION_FAILED'
          ? t('workspace.nameInvalid', { max: WORKSPACE_NAME_MAX })
          : `${t('workspace.settings.failed')} ${describe(failure)}`,
      );
    }
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <SettingsCard
        title={t('settings.general.workspace')}
        footer={
          <>
            <SaveOutcome
              outcome={state === 'saved' ? { ok: true, words: t('profile.saved') } : null}
            />
            <Button type="submit" variant="primary" busy={state === 'busy'} disabled={!changed}>
              {t('workspace.settings.save')}
            </Button>
          </>
        }
      >
        <SettingsTextRow
          ref={field}
          readOnly={state === 'busy'}
          label={t('workspace.create.name')}
          hint={t('settings.general.nameHint')}
          value={begun.values.name}
          maxLength={WORKSPACE_NAME_MAX}
          autoComplete="off"
          {...(problem === null ? {} : { error: problem })}
          onChange={(event) => {
            begun.change({ name: event.target.value });
            setState('idle');
          }}
        />
        <BegunNotice
          className={cardNoticeClasses}
          back={begun.back}
          meanwhile={begun.meanwhile.map(() => t('workspace.create.name'))}
          onClear={() => {
            begun.clear();
            setProblem(null);
            field.current?.focus();
          }}
        />
        <SettingsRow
          label={t('settings.general.address')}
          description={t('settings.general.addressHint')}
          fill
        >
          <span className="flex w-full min-w-0 items-center gap-2">
            {/* Cut with an ellipsis, said in full on hover: a flex box clips its words without one. */}
            <code
              title={address}
              className="flex h-control min-w-0 flex-1 items-center rounded-md border-hairline border-border-subtle bg-surface-000 px-3 font-mono text-caption text-ink max-narrow:h-touch"
            >
              <span className="truncate">{address}</span>
            </code>
            <Button
              glyph="copy"
              onClick={() => {
                copyText(address);
              }}
            >
              {t('common.copy')}
            </Button>
          </span>
        </SettingsRow>
      </SettingsCard>
    </form>
  );
};
