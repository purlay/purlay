/**
 * The words the workspace does not allow (D-480), on General, for its owners and admins: what is on the list, each with the way
 * off it, a field that takes several at once, and the server's own short list in one press. Empty until somebody adds one,
 * and then nothing is refused. Only additions and removals are sent, so that two people changing it both have their way, and
 * the server's answer is the list from then on.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FORBIDDEN_WORD_LENGTH_MAX,
  FORBIDDEN_WORDS_MAX,
  type ChangeForbiddenWordsRequest,
} from '@purlay/types';
import { useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { IconButton } from '../../../ui/icon-button';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { TextField } from '../../../ui/text-field';
import { SaveOutcome, SettingsCard, cardBodyClasses, cardRowClasses } from '../page';
import { failureInPlace } from '../../../data/held-read';

/** What was typed, as separate entries: a comma or a new line parts them, since an entry may be of several words. */
const entriesOf = (typed: string): string[] => [
  ...new Set(
    typed
      .split(/[,\n]/u)
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ''),
  ),
];

export const ForbiddenWordsCard = ({
  workspaceId,
}: {
  readonly workspaceId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; words: string } | null>(null);
  const list = useQuery({
    queryKey: keys.forbiddenWords(workspaceId),
    queryFn: async ({ signal }) => await api.forbiddenWords(workspaceId, signal),
  });

  /** Sends one change; whether it was made. The list drawn is always the server's answer. */
  const change = async (
    input: ChangeForbiddenWordsRequest,
    done: (words: readonly string[]) => string,
  ): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setProblem(null);
    setOutcome(null);
    try {
      const saved = await api.changeForbiddenWords(workspaceId, input);
      client.setQueryData(keys.forbiddenWords(workspaceId), saved);
      setOutcome({ ok: true, words: done(saved.words) });
      return true;
    } catch (failure) {
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED')
        setProblem(t('settings.forbiddenWords.invalid', { max: FORBIDDEN_WORD_LENGTH_MAX }));
      else
        setOutcome({
          ok: false,
          words: `${t('settings.forbiddenWords.failed')} ${describe(failure)}`,
        });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const entries = entriesOf(typed);
    if (entries.length === 0) return;
    if (entries.some((entry) => entry.length > FORBIDDEN_WORD_LENGTH_MAX)) {
      setProblem(t('settings.forbiddenWords.invalid', { max: FORBIDDEN_WORD_LENGTH_MAX }));
      return;
    }
    if (await change({ add: entries }, () => t('settings.forbiddenWords.added'))) setTyped('');
  };

  const card = (children: React.ReactNode): React.JSX.Element => (
    <SettingsCard
      title={t('settings.forbiddenWords.title')}
      description={t('settings.forbiddenWords.description')}
      {...(outcome === null ? {} : { footer: <SaveOutcome outcome={outcome} /> })}
    >
      {children}
    </SettingsCard>
  );

  if (failureInPlace(list))
    return card(
      <div className={cardRowClasses}>
        <p className="min-w-0 flex-1 text-body text-ink-muted">{describe(list.error)}</p>
        <Button
          onClick={() => {
            void list.refetch();
          }}
        >
          {t('common.retry')}
        </Button>
      </div>,
    );
  if (list.data === undefined)
    return card(
      <LoadingStatus label={t('common.loading')} className={cardBodyClasses}>
        <Skeleton />
      </LoadingStatus>,
    );
  const { words } = list.data;
  const full = words.length >= FORBIDDEN_WORDS_MAX;
  return card(
    <>
      <form
        className="flex items-start gap-3 px-6 py-5 max-narrow:flex-col max-narrow:items-stretch max-narrow:px-4"
        onSubmit={(event) => {
          void add(event);
        }}
      >
        <div className="min-w-0 flex-1">
          <TextField
            label={t('settings.forbiddenWords.add')}
            hint={t(full ? 'settings.forbiddenWords.full' : 'settings.forbiddenWords.hint', {
              max: FORBIDDEN_WORDS_MAX,
            })}
            value={typed}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            disabled={full}
            readOnly={busy}
            {...(problem === null ? {} : { error: problem })}
            onChange={(event) => {
              setTyped(event.currentTarget.value);
              setProblem(null);
            }}
          />
        </div>
        <Button type="submit" busy={busy} disabled={full || entriesOf(typed).length === 0}>
          {t('settings.forbiddenWords.submit')}
        </Button>
      </form>
      {words.length === 0 ? (
        <div className={cardRowClasses}>
          <p className="min-w-0 flex-1 text-body text-ink-muted">
            {t('settings.forbiddenWords.none')}
          </p>
          <Button
            busy={busy}
            onClick={() => {
              void change({ starter: true }, (now) =>
                t('settings.forbiddenWords.starterAdded', { count: now.length }),
              );
            }}
          >
            {t('settings.forbiddenWords.starter')}
          </Button>
        </div>
      ) : (
        <ul
          aria-label={t('settings.forbiddenWords.list')}
          className="flex max-h-palette-list flex-wrap gap-2 overflow-y-auto border-t-hairline border-border-subtle px-6 py-5 max-narrow:px-4"
        >
          {words.map((word) => (
            <li
              key={word}
              className="inline-flex max-w-full items-center gap-1 rounded-md border-hairline border-border-subtle bg-surface-050 pl-3 text-label text-ink"
            >
              <span className="min-w-0 break-words">{word}</span>
              <IconButton
                glyph="close"
                label={t('settings.forbiddenWords.remove', { word })}
                aria-disabled={busy}
                onClick={() => {
                  void change({ remove: [word] }, () =>
                    t('settings.forbiddenWords.removed', { word }),
                  );
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </>,
  );
};
