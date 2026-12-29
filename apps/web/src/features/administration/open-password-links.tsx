/**
 * The links to choose a password that still open (D-503), above the accounts and only while there are any: whom each is for,
 * who made it and until when, never the link itself, which nobody can see again. A new one takes the place of the one there
 * is; withdrawn, it stops opening at once.
 */
import type { ServerPasswordLink } from '@purlay/types';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { useAnnounce } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { MAIN_ID } from '../../ui/main';
import { SettingsCard } from '../settings/page';
import { ChangeFailure, Inset } from '../settings/server-parts';
import { useAdministrationClient } from './context';
import { Pagination, usePages } from './parts';
import type { LinkFor } from './password-link-dialog';

const targetOf = ({ userId, email, name }: ServerPasswordLink): LinkFor =>
  userId === null
    ? { kind: 'person', email, name }
    : { kind: 'account', id: userId, email, name: name ?? email };

const LinkRow = ({
  link,
  busy,
  waiting,
  onRenew,
  onWithdraw,
}: {
  readonly link: ServerPasswordLink;
  readonly busy: boolean;
  /** Another link is being withdrawn. */
  readonly waiting: boolean;
  readonly onRenew: () => void;
  readonly onWithdraw: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const nameId = useId();
  const isNew = link.userId === null;
  return (
    <li className="flex items-center justify-between gap-6 not-last:border-b-hairline border-border-subtle px-6 py-4 max-narrow:flex-col max-narrow:items-stretch max-narrow:gap-3 max-narrow:px-4">
      <div className="flex min-w-0 flex-col">
        <h3 id={nameId} className="text-label text-ink wrap-anywhere">
          {link.name ?? link.email}
        </h3>
        <p className="text-caption text-ink-muted wrap-anywhere">
          {[
            ...(link.name === null ? [] : [link.email]),
            ...(isNew ? [t('admin.openLinks.newPerson')] : []),
          ].join(' · ')}
        </p>
        <p className="text-caption text-ink-muted wrap-anywhere">
          {t('invite.admin.row', {
            name: link.madeBy.displayName,
            until: format.absolute(link.expiresAt),
          })}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button disabled={busy || waiting} aria-describedby={nameId} onClick={onRenew}>
          {t('admin.openLinks.renew')}
        </Button>
        <Button
          variant="dangerQuiet"
          busy={busy}
          waiting={waiting}
          aria-describedby={nameId}
          onClick={onWithdraw}
        >
          {t('admin.openLinks.withdraw')}
        </Button>
      </div>
    </li>
  );
};

export const OpenPasswordLinks = ({
  onRenew,
}: {
  readonly onRenew: (target: LinkFor) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const announce = useAnnounce();
  const pages = usePages();
  const list = useRef<HTMLUListElement>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const query = useQuery({
    queryKey: keys.serverPasswordLinksPage(pages.after),
    queryFn: async ({ signal }) => await client.passwordLinks(pages.after, signal),
    retry: false,
    // A page turned keeps the one before until the next is here: the accounts under the card do not jump.
    placeholderData: keepPreviousData,
  });
  const links = query.data?.data ?? [];
  // A withdrawn link's button goes with it: once it is off the page the focus is for the rest, or the page where none is left.
  const withdrawn = useRef(false);
  const { previous } = pages;
  const emptied = query.data?.data.length === 0 && !query.isPlaceholderData && pages.hasPrevious;
  useEffect(() => {
    if (emptied) {
      previous();
      return;
    }
    if (!withdrawn.current || query.isPlaceholderData) return;
    // What a page held before is drawn while it is read again, and may be gone by then too.
    withdrawn.current = query.isFetching;
    if (document.activeElement === document.body)
      (list.current ?? document.getElementById(MAIN_ID))?.focus();
  }, [query.data, query.isPlaceholderData, query.isFetching, emptied]);

  const withdraw = async (id: string): Promise<void> => {
    if (withdrawing !== null) return;
    setWithdrawing(id);
    setFailure(null);
    try {
      await client.withdrawPasswordLink(id);
      withdrawn.current = true;
      announce('polite', t('admin.openLinks.withdrawn'));
      await queries.invalidateQueries({ queryKey: keys.serverPasswordLinks });
    } catch (caught) {
      setFailure(caught);
    } finally {
      setWithdrawing(null);
    }
    await queries.invalidateQueries({ queryKey: keys.serverAudit });
  };

  if (!query.isError && links.length === 0) return null;
  return (
    <SettingsCard title={t('admin.openLinks')} description={t('admin.openLinks.body')}>
      {query.isError && (
        <Inset className="flex-row items-center justify-between">
          <p role="alert" className="min-w-0 text-body text-ink-muted">
            {t('settings.invitations.failed')}
          </p>
          <Button
            busy={query.isFetching}
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </Inset>
      )}
      {links.length > 0 && (
        <ul ref={list} tabIndex={-1} aria-label={t('admin.openLinks')} className="outline-none">
          {links.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              busy={withdrawing === link.id}
              waiting={withdrawing !== null && withdrawing !== link.id}
              onRenew={() => {
                onRenew(targetOf(link));
              }}
              onWithdraw={() => {
                void withdraw(link.id);
              }}
            />
          ))}
        </ul>
      )}
      {failure !== null && (
        <Inset>
          <ChangeFailure failure={failure} />
        </Inset>
      )}
      {(pages.hasPrevious || (query.data?.nextCursor ?? null) !== null) && (
        <Inset>
          <Pagination
            pages={pages}
            nextCursor={query.data?.nextCursor ?? null}
            busy={query.isFetching}
          />
        </Inset>
      )}
    </SettingsCard>
  );
};
