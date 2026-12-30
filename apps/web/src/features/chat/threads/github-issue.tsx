/**
 * A thread's GitHub work, and making an issue from it (D-246 §2, §4): what the root already points at, and a
 * review in which the person sees the exact text and the destination before anything is sent.
 *
 * Drawn only where the workspace has an installation in use — otherwise nothing of GitHub is offered. Making
 * an issue needs the person's own authorization, asked for here when it is missing and never at sign-in. The
 * request is kept as it was sent while GitHub's answer is not known, so Check again is the same request — the
 * server finds the issue by its marker rather than making a second. Other words are a new request with a new
 * id (`new-issue.ts`). Nothing here resolves the question.
 *
 * Closed other than by Cancel, it opens again as it was left (D-520), a request GitHub has not answered with it. The
 * tick that lets a private channel's words out is never kept: it is asked for again.
 */
import {
  GITHUB_ISSUE_BODY_MAX,
  GITHUB_ISSUE_TITLE_MAX,
  githubIssueMarker,
  type GitHubAppStatus,
  type GitHubIssueOutcome,
  type GitHubRepository,
  type Message,
} from '@purlay/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { codeOf } from '../../../data/failure';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { threadHref } from '../../../router/routes';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { Dialog } from '../../../ui/dialog';
import { Select } from '../../../ui/select';
import { TextField } from '../../../ui/text-field';
import { Note } from '../../setup/parts';
import { GitHubLinkDialog } from './github-link';
import { useNewIssue, type NewIssueState } from './new-issue';
import { leave } from '../../sign-in/leave';
import { useWorkspace } from '../../shell/workspace';
import { EXTERNAL_LINK } from '../../../ui/external-link';
import { failureInPlace } from '../../../data/held-read';

/** Whether GitHub work can be made here: as the server says it, or by the installation where it is older and does not. */
const canUse = ({ available, usable, installation }: GitHubAppStatus): boolean =>
  available && (usable ?? (installation !== null && !installation.suspended));

export const GitHubWorkPanel = ({
  root,
  member,
  channelIsPublic,
}: {
  readonly root: Message;
  readonly member: boolean;
  readonly channelIsPublic: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const api = useApi();
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const status = useQuery({
    queryKey: keys.githubApp(workspace.id),
    queryFn: async ({ signal }) => await api.githubApp(workspace.id, signal),
  });
  const work = root.thread?.githubWork ?? [];
  const mayCreate =
    status.data !== undefined && canUse(status.data) && member && root.deletedAt === null;
  if (work.length === 0 && !mayCreate) return null;
  return (
    <section
      className="mx-2 mt-3 flex flex-col gap-2 rounded-row border-hairline border-border-subtle bg-surface-050 p-3"
      aria-label={t('githubIssue.work.title')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-label font-semibold text-ink">{t('githubIssue.work.title')}</h3>
        {mayCreate && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              onClick={() => {
                setLinking(true);
              }}
            >
              {t('githubIssue.work.link')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(true);
              }}
            >
              {t('githubIssue.work.create')}
            </Button>
          </div>
        )}
      </div>
      {work.length > 0 && (
        <ul className="flex flex-col gap-1">
          {work.map((link) => (
            <li key={link.id} className="flex flex-wrap items-baseline gap-2 text-body">
              <a
                href={link.url}
                {...EXTERNAL_LINK}
                className="break-all text-accent-text hover:underline"
              >
                {`${link.repository}#${String(link.number)}`}
              </a>
              <span className="min-w-0 break-words text-ink">{link.title}</span>
              <span className="text-caption text-ink-muted">{t(`github.state.${link.state}`)}</span>
            </li>
          ))}
        </ul>
      )}
      {linking && (
        <GitHubLinkDialog
          rootId={root.id}
          channelId={root.channelId}
          onClose={() => {
            setLinking(false);
          }}
        />
      )}
      {open && (
        <GitHubIssueDialog
          root={root}
          channelIsPublic={channelIsPublic}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </section>
  );
};

const AGAIN = {
  repository: 'githubIssue.repository.label',
  copy: 'githubIssue.copy.label',
} as const;

/** The exact words and where they go, before anything is sent. */
const Review = ({
  repository,
  login,
  title,
  text,
}: {
  /** `null` while none is chosen: there is nowhere to say that it goes. */
  readonly repository: string | null;
  readonly login: string;
  readonly title: string;
  readonly text: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (repository === null) return null;
  return (
    <section
      aria-label={t('githubIssue.review.heading')}
      className="flex flex-col gap-2 rounded-md border-hairline border-border-subtle bg-surface-050 p-3"
    >
      <h3 className="text-label font-semibold text-ink">{t('githubIssue.review.heading')}</h3>
      <p className="text-caption text-ink-muted">
        {t('githubIssue.review.destination', {
          repository,
          login,
        })}
      </p>
      <p className="break-words text-body font-semibold text-ink">{title}</p>
      <pre className="max-h-code overflow-auto whitespace-pre-wrap break-words font-mono text-caption text-ink">
        {text}
      </pre>
      <p className="text-caption text-ink-muted">{t('githubIssue.review.marker')}</p>
    </section>
  );
};

/** One that was chosen and is not offered any more has a line of its own, or the first would seem to be the one. */
const RepositorySelect = ({
  field,
  id,
  choices,
  chosen,
  disabled,
  onChoose,
}: {
  readonly field: React.Ref<HTMLSelectElement>;
  readonly id: string;
  readonly choices: readonly GitHubRepository[];
  readonly chosen: NewIssueState['repository'];
  readonly disabled: boolean;
  readonly onChoose: (repositoryId: number) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Select
      ref={field}
      id={id}
      value={String(chosen?.id ?? '')}
      disabled={disabled}
      onChange={(event) => {
        onChoose(Number(event.target.value));
      }}
    >
      {!choices.some((choice) => choice.id === chosen?.id) && (
        <option value={chosen?.id ?? ''} disabled>
          {chosen?.fullName ?? t('githubIssue.repository.choose')}
        </option>
      )}
      {choices.map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.private
            ? t('githubIssue.repository.private', { name: choice.fullName })
            : choice.fullName}
        </option>
      ))}
    </Select>
  );
};

const GitHubIssueDialog = ({
  root,
  channelIsPublic,
  onClose,
}: {
  readonly root: Message;
  readonly channelIsPublic: boolean;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { workspace } = useWorkspace();
  const field = useId();
  const here = threadHref(workspace.slug, root.channelId, root.id);
  const repositoryField = useRef<HTMLSelectElement>(null);
  const [busy, setBusy] = useState(false);

  const status = useQuery({
    queryKey: keys.githubApp(workspace.id),
    queryFn: async ({ signal }) => await api.githubApp(workspace.id, signal),
  });
  const authorization = status.data?.authorization ?? null;
  const repositories = useQuery({
    queryKey: keys.githubRepositories(workspace.id),
    queryFn: async ({ signal }) => await api.githubRepositories(workspace.id, signal),
    enabled: authorization !== null,
    // What GitHub lists for this person now: asked again each time the dialog opens, never kept.
    gcTime: 0,
    retry: false,
  });
  const choices: readonly GitHubRepository[] = repositories.data?.repositories ?? [];
  const issue = useNewIssue(root, { here, channelIsPublic, choices });
  const { begun, repository, copy, request, result, setResult, waiting } = issue;
  const { title, body } = issue.words;

  // What is waiting on GitHub is not changed: the same words are the same request.
  const locked = busy || waiting;

  const send = async (): Promise<void> => {
    if (!ready || busy) return;
    setBusy(true);
    const asking = issue.press();
    try {
      asking.answered(await api.createGitHubIssue(root.id, request));
    } catch (failure) {
      if (codeOf(failure) === 'GITHUB_AUTHORIZATION_REQUIRED') {
        await client.invalidateQueries({ queryKey: keys.githubApp(workspace.id) });
        setResult({ kind: 'none' });
      } else {
        if (codeOf(failure) === 'GITHUB_REQUEST_CONFLICT') asking.refused();
        setResult({ kind: 'failed', words: describe(failure) });
      }
    } finally {
      setBusy(false);
    }
  };

  const authorize = async (): Promise<void> => {
    setBusy(true);
    try {
      leave.to((await api.startGitHubAuthorization(here)).url);
    } catch (failure) {
      setResult({ kind: 'failed', words: describe(failure) });
      setBusy(false);
    }
  };

  const created =
    result.kind === 'outcome' && result.outcome.status === 'created' ? result.outcome.link : null;
  const text = `${body}${body === '' ? '' : '\n\n'}${githubIssueMarker(request.clientRequestId)}`;
  const ready = issue.ready && created === null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t('githubIssue.dialog.title')}
      description={t('githubIssue.dialog.description')}
      closeLabel={t('common.close')}
      size="wide"
      footer={
        <>
          <Button
            disabled={busy}
            onClick={() => {
              begun.done();
              onClose();
            }}
          >
            {created === null ? t('common.cancel') : t('githubIssue.done')}
          </Button>
          {authorization !== null && created === null && (
            <Button
              variant="primary"
              busy={busy}
              disabled={!ready || busy}
              onClick={() => {
                void send();
              }}
            >
              {waiting
                ? t('githubIssue.state.checkAgain')
                : result.kind === 'failed'
                  ? t('githubIssue.state.tryAgain')
                  : t('githubIssue.create')}
            </Button>
          )}
        </>
      }
    >
      {status.isPending ? null : authorization === null ? (
        <div className="flex flex-col gap-3">
          <p className="text-body text-ink">{t('githubIssue.authorize.body')}</p>
          <div>
            <Button
              variant="primary"
              busy={busy}
              onClick={() => {
                void authorize();
              }}
            >
              {t('githubIssue.authorize.action')}
            </Button>
          </div>
          {result.kind === 'failed' && <Note tone="warn">{result.words}</Note>}
        </div>
      ) : failureInPlace(repositories) ? (
        <div className="flex flex-col gap-3">
          <Note tone="warn">{`${t('githubIssue.repository.failed')} ${describe(repositories.error)}`}</Note>
          <div>
            <Button
              onClick={() => {
                void repositories.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        </div>
      ) : repositories.isPending ? null : choices.length === 0 ? (
        <Note tone="warn">{t('githubIssue.repository.empty')}</Note>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !busy) void send();
          }}
        >
          <div className="flex flex-col gap-1 text-label text-ink">
            <label htmlFor={`${field}-repository`}>{t('githubIssue.repository.label')}</label>
            <RepositorySelect
              field={repositoryField}
              id={`${field}-repository`}
              choices={choices}
              chosen={repository}
              disabled={locked}
              onChoose={issue.chooseRepository}
            />
          </div>
          <BegunNotice
            back={begun.back && !waiting}
            again={issue.again.map((name) => t(AGAIN[name]))}
            onClear={() => {
              issue.clear();
              repositoryField.current?.focus();
            }}
          />
          <TextField
            label={t('githubIssue.title.label')}
            value={title}
            maxLength={GITHUB_ISSUE_TITLE_MAX}
            disabled={locked}
            onChange={(event) => {
              issue.write({ title: event.target.value });
            }}
          />
          <div className="flex flex-col gap-1 text-label text-ink">
            <label htmlFor={`${field}-body`}>{t('githubIssue.body.label')}</label>
            <textarea
              id={`${field}-body`}
              rows={8}
              value={body}
              maxLength={GITHUB_ISSUE_BODY_MAX}
              disabled={locked}
              className="w-full resize-y rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-3 py-2 font-mono text-caption text-ink"
              onChange={(event) => {
                issue.write({ body: event.target.value });
              }}
            />
          </div>
          {!channelIsPublic && (
            <label className="flex items-start gap-2 text-body text-ink">
              <Checkbox
                checked={copy}
                disabled={locked}
                onChange={(event) => {
                  issue.allowCopy(event.target.checked);
                }}
              />
              {t('githubIssue.copy.label')}
            </label>
          )}
          <Review
            repository={repository?.fullName ?? null}
            login={authorization.login}
            title={title}
            text={text}
          />
          {result.kind === 'failed' && <Note tone="warn">{result.words}</Note>}
          {result.kind === 'outcome' && <Outcome outcome={result.outcome} />}
        </form>
      )}
    </Dialog>
  );
};

/** What GitHub's answer comes to, in words; a created issue is a link to it. */
const Outcome = ({ outcome }: { readonly outcome: GitHubIssueOutcome }): React.JSX.Element => {
  const { t } = useI18n();
  switch (outcome.status) {
    case 'created':
      return (
        <Note tone="good">
          {t('githubIssue.state.created', {
            repository: outcome.link.repository,
            number: String(outcome.link.number),
          })}{' '}
          <a href={outcome.link.url} {...EXTERNAL_LINK} className="break-all underline">
            {outcome.link.url}
          </a>
        </Note>
      );
    case 'pending':
      return <Note tone="warn">{t('githubIssue.state.pending')}</Note>;
    case 'unknown':
      return <Note tone="warn">{t('githubIssue.state.unknown')}</Note>;
    case 'refused':
      return <Note tone="warn">{t(`githubIssue.state.refused.${outcome.reason}`)}</Note>;
  }
};
