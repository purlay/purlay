/** Outgoing hooks: explicit content sharing, one-time secrets and delivery evidence (D-312). */
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { CreatedOutgoingWebhook, OutgoingWebhook, WebhookEventType } from '@purlay/types';
import { acceptWebhook } from './webhook-cache';
import { IntegrationCard } from './integration-card';
import { isApiError } from '../../../data/errors';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { Icon } from '../../../components/icon';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { Checkbox } from '../../../ui/checkbox';
import { useContentPorts } from '../../content/content-ports';
import { failureInPlace } from '../../../data/held-read';

const events: readonly WebhookEventType[] = [
  'message.created',
  'thread.resolved',
  'thread.reopened',
];

const Attempts = ({
  channelId,
  hookId,
  deliveryId,
}: {
  readonly channelId: string;
  readonly hookId: string;
  readonly deliveryId: string;
}): React.JSX.Element => {
  const api = useApi();
  const { t, format } = useI18n();
  const describe = useDescribeFailure();
  const query = useQuery({
    queryKey: ['webhook-attempts', deliveryId],
    queryFn: async ({ signal }) => await api.webhookAttempts(channelId, hookId, deliveryId, signal),
  });
  if (query.isPending) return <p role="status">{t('common.loading')}</p>;
  if (failureInPlace(query) || query.data === undefined)
    return (
      <div>
        <p role="alert">{describe(query.error)}</p>
        <Button
          onClick={() => {
            void query.refetch();
          }}
        >
          {t('common.retry')}
        </Button>
      </div>
    );
  return (
    <ul className="flex flex-col gap-1 text-caption text-ink-muted">
      {query.data.length === 0 ? (
        <li>{t('outHooks.noAttempts')}</li>
      ) : (
        query.data.map((attempt) => (
          <li key={attempt.id}>
            {format.absolute(attempt.attemptedAt)} · {attempt.status ?? attempt.error} ·{' '}
            {format.number(attempt.durationMs)} ms
          </li>
        ))
      )}
    </ul>
  );
};

const Deliveries = ({
  channelId,
  hook,
}: {
  readonly channelId: string;
  readonly hook: OutgoingWebhook;
}): React.JSX.Element => {
  const api = useApi();
  const { t, format } = useI18n();
  const describe = useDescribeFailure();
  const [attempts, setAttempts] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: ['webhook-deliveries', hook.id],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      await api.webhookDeliveries(channelId, hook.id, pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
  const retry = async (id: string): Promise<void> => {
    setBusy(id);
    setFailure(null);
    try {
      await api.retryWebhookDelivery(channelId, hook.id, id);
      await query.refetch();
    } catch (error) {
      setFailure(describe(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t-hairline border-border-subtle pt-4">
      <h4 className="text-label font-semibold">{t('outHooks.deliveries')}</h4>
      {query.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : failureInPlace(query) || query.data === undefined ? (
        <div>
          <p role="alert">{describe(query.error)}</p>
          <Button
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : query.data.pages.every((page) => page.data.length === 0) ? (
        <p className="text-body text-ink-muted">{t('outHooks.emptyDeliveries')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {query.data.pages
            .flatMap((page) => page.data)
            .map((delivery) => (
              <li
                key={delivery.id}
                className="flex min-w-0 flex-col gap-1 border-b-hairline border-border-subtle pb-2"
              >
                <span className="break-words text-label">
                  {delivery.eventType} · {t(`outHooks.state.${delivery.state}`)}
                </span>
                <span className="text-caption text-ink-muted">
                  {format.absolute(delivery.createdAt)} ·{' '}
                  {t('outHooks.attemptCount', { count: delivery.attemptCount })} ·{' '}
                  {delivery.lastStatus ?? delivery.lastError ?? '—'}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => {
                      setAttempts(attempts === delivery.id ? null : delivery.id);
                    }}
                  >
                    {t('outHooks.attempts')}
                  </Button>
                  {delivery.state === 'failed' && !hook.paused && (
                    <Button
                      busy={busy === delivery.id}
                      onClick={() => {
                        void retry(delivery.id);
                      }}
                    >
                      {t('common.retry')}
                    </Button>
                  )}
                </div>
                {attempts === delivery.id && (
                  <Attempts channelId={channelId} hookId={hook.id} deliveryId={delivery.id} />
                )}
              </li>
            ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          busy={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {t('outHooks.more')}
        </Button>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-danger-text">
          {failure}
        </p>
      )}
    </div>
  );
};

const Hook = ({
  channelId,
  hook,
  onSecret,
  onChanged,
}: {
  readonly channelId: string;
  readonly hook: OutgoingWebhook;
  readonly onSecret: (created: CreatedOutgoingWebhook) => void;
  readonly onChanged: (id: string, row: OutgoingWebhook | 'revoke' | undefined) => Promise<void>;
}): React.JSX.Element => {
  const api = useApi();
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [confirm, setConfirm] = useState<'rotate' | 'revoke' | null>(null);
  const run = async (
    action: () => Promise<OutgoingWebhook | 'revoke' | undefined>,
  ): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      const row = await action();
      setConfirm(null);
      await onChanged(hook.id, row);
    } catch (error) {
      setFailure(describe(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex min-w-0 flex-col gap-3 border-border-subtle py-4 first:pt-0 not-last:border-b-hairline last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="min-w-0 wrap-anywhere text-body font-semibold text-ink">{hook.name}</h4>
        <span
          className={cn(
            'inline-flex items-center gap-1 text-caption',
            hook.paused ? 'text-ink-muted' : 'text-success-text',
          )}
        >
          <Icon name={hook.paused ? 'sending' : 'resolved'} size="sm" />
          {hook.paused ? t('outHooks.paused') : t('outHooks.active')}
        </span>
      </div>
      <p className="break-all rounded-md bg-surface-050 px-3 py-2 font-mono text-caption text-ink-muted">
        {hook.url}
      </p>
      <p className="text-caption text-ink-muted">
        {hook.events.map((event) => t(`outHooks.event.${event}`)).join(' · ')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="ghost"
          busy={busy}
          onClick={() => {
            void run(async () => {
              await api.changeOutgoingWebhook(channelId, hook.id, !hook.paused);
              return { ...hook, paused: !hook.paused };
            });
          }}
        >
          {hook.paused ? t('outHooks.resume') : t('outHooks.pause')}
        </Button>
        <Button
          busy={busy}
          disabled={hook.paused}
          onClick={() => {
            void run(async () => {
              await api.testOutgoingWebhook(channelId, hook.id);
              setHistory(true);
              return undefined;
            });
          }}
        >
          {t('outHooks.test')}
        </Button>
        <Button
          variant="ghost"
          glyph="history"
          aria-expanded={history}
          onClick={() => {
            setHistory(!history);
          }}
        >
          {t('outHooks.deliveries')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setConfirm('rotate');
          }}
        >
          {t('outHooks.rotate')}
        </Button>
        <Button
          // Quiet on every row; the step that takes it, just below, is the red one.
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setConfirm('revoke');
          }}
        >
          {t('hooks.revoke')}
        </Button>
      </div>
      {confirm !== null && (
        <div className="flex flex-col gap-3 rounded-md border-hairline border-border-subtle bg-surface-050 p-3">
          <p className="text-label text-ink">
            {confirm === 'rotate' ? t('outHooks.rotateConfirm') : t('outHooks.revokeConfirm')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                setConfirm(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              busy={busy}
              variant={confirm === 'revoke' ? 'danger' : 'dangerQuiet'}
              onClick={() => {
                void run(async () => {
                  if (confirm === 'rotate') {
                    const rotated = await api.rotateOutgoingWebhook(channelId, hook.id);
                    onSecret(rotated);
                    return rotated.webhook;
                  }
                  await api.changeOutgoingWebhook(channelId, hook.id, 'revoke');
                  return 'revoke';
                });
              }}
            >
              {confirm === 'rotate' ? t('outHooks.rotate') : t('hooks.revoke')}
            </Button>
          </div>
        </div>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-danger-text">
          {failure}
        </p>
      )}
      {history && <Deliveries channelId={channelId} hook={hook} />}
    </li>
  );
};

const ChannelOutgoingWebhooks = ({
  channelId,
}: {
  readonly channelId: string;
}): React.JSX.Element => {
  const api = useApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const ports = useContentPorts();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const [url, setUrl] = useState('');
  const [selected, setSelected] = useState<readonly WebhookEventType[]>(['message.created']);
  const [created, setCreated] = useState<CreatedOutgoingWebhook | null>(null);
  useEffect(() => {
    if (adding) nameInput.current?.focus();
    else if (created === null && wasEditing.current) addButton.current?.focus();
    wasEditing.current = adding || created !== null;
  }, [adding, created]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [fields, setFields] = useState<Readonly<Record<string, string>>>({});
  const secretHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (created !== null) focusOnArrival(secretHeading.current);
  }, [created]);
  const query = useQuery({
    queryKey: ['outgoing-webhooks', channelId],
    queryFn: async ({ signal }) => await api.outgoingWebhooks(channelId, signal),
  });
  const reread = async (id: string, row: OutgoingWebhook | 'revoke' | undefined): Promise<void> => {
    if (row === undefined)
      await client.invalidateQueries({ queryKey: ['outgoing-webhooks', channelId] });
    else
      await acceptWebhook(
        client,
        ['outgoing-webhooks', channelId],
        id,
        row === 'revoke' ? null : row,
      );
  };
  const make = async (event: React.SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setFailure(null);
    setFields({});
    try {
      const result = await api.createOutgoingWebhook(channelId, {
        name: name.trim(),
        url: url.trim(),
        events: [...selected],
      });
      setCreated(result);
      setAdding(false);
      setName('');
      setUrl('');
      await reread(result.webhook.id, result.webhook);
    } catch (error) {
      if (isApiError(error) && error.code === 'VALIDATION_FAILED') setFields(error.fields);
      setFailure(describe(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <IntegrationCard glyph="send" title={t('outHooks.title')} body={t('outHooks.body')}>
      {query.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : query.data === undefined ? (
        <div>
          <p role="alert">{describe(query.error)}</p>
          <Button
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : query.data.length === 0 ? (
        <p className="border-t-hairline border-border-subtle pt-3 text-label text-ink-muted">
          {t('outHooks.empty')}
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {query.data.map((hook) => (
            <Hook
              key={hook.id}
              channelId={channelId}
              hook={hook}
              onSecret={setCreated}
              onChanged={reread}
            />
          ))}
        </ul>
      )}
      {query.isError && query.data !== undefined && (
        <div>
          <p role="alert">
            {t('outHooks.refreshFailed')} {describe(query.error)}
          </p>
          <Button
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {created !== null ? (
        <div className="flex min-w-0 flex-col gap-3 rounded-md border-hairline border-border-subtle bg-surface-050 p-4">
          <h4 ref={secretHeading} tabIndex={-1} className="text-label font-semibold">
            {t('outHooks.secret')}
          </h4>
          <p className="text-body text-ink-muted">{t('outHooks.secretOnce')}</p>
          <code className="select-all break-all rounded-md border-hairline border-border-subtle bg-surface-100 p-3 text-label text-ink">
            {created.secret}
          </code>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                void ports.copy(created.secret).then(
                  () => {
                    setCopied(true);
                  },
                  () => {
                    setFailure(t('failure.copy'));
                  },
                );
              }}
            >
              {t('common.copy')}
            </Button>
            <Button
              onClick={() => {
                setCreated(null);
                setCopied(false);
              }}
            >
              {t('hooks.setup.done')}
            </Button>
          </div>
          {copied && <p role="status">{t('common.copied')}</p>}
        </div>
      ) : (query.data?.length ?? 0) > 0 && !adding ? (
        <div className="flex justify-end border-t-hairline border-border-subtle pt-3">
          <Button
            ref={addButton}
            glyph="add"
            onClick={() => {
              setAdding(true);
            }}
          >
            {t('outHooks.make')}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            void make(event);
          }}
          className="flex flex-col gap-4 border-t-hairline border-border-subtle pt-4"
        >
          <TextField
            ref={nameInput}
            label={t('outHooks.name')}
            placeholder={t('outHooks.namePlaceholder')}
            {...(fields['name'] === undefined ? {} : { error: t('hooks.nameInvalid') })}
            value={name}
            required
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <TextField
            label={t('outHooks.url')}
            {...(fields['url'] === undefined ? {} : { error: t('outHooks.urlInvalid') })}
            type="url"
            placeholder="https://example.com/webhooks/purlay"
            value={url}
            required
            autoComplete="off"
            onChange={(event) => {
              setUrl(event.target.value);
            }}
          />
          <fieldset className="flex min-w-0 flex-col rounded-md border-hairline border-border-subtle">
            <legend className="mx-3 px-1 text-label font-medium text-ink">
              {t('outHooks.events')}
            </legend>
            {events.map((event) => (
              <label
                key={event}
                className="flex min-h-control cursor-pointer items-start gap-3 px-3 py-2 text-label text-ink hover:bg-surface-050 max-narrow:min-h-touch"
              >
                <Checkbox
                  checked={selected.includes(event)}
                  onChange={(change) => {
                    setSelected(
                      change.target.checked
                        ? [...selected, event]
                        : selected.filter((value) => value !== event),
                    );
                  }}
                />
                {t(`outHooks.event.${event}`)}
              </label>
            ))}
          </fieldset>
          {fields['events'] !== undefined && (
            <p role="alert" className="text-body text-danger-text">
              {t('outHooks.eventsInvalid')}
            </p>
          )}
          <p className="flex items-start gap-2 rounded-md bg-warning-subtle p-3 text-caption text-warning-text">
            <Icon name="info" size="sm" />
            {t('outHooks.disclosure')}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {adding && (
              <Button
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                }}
              >
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit" glyph="add" busy={busy}>
              {t('outHooks.make')}
            </Button>
          </div>
        </form>
      )}
      {failure !== null && (
        <p role="alert" className="text-body text-danger-text">
          {failure}
        </p>
      )}
    </IntegrationCard>
  );
};

/** A changed channel gets fresh form and one-time credential state, including late responses. */
export const OutgoingWebhooks = ({
  channelId,
}: {
  readonly channelId: string;
}): React.JSX.Element => <ChannelOutgoingWebhooks key={channelId} channelId={channelId} />;
