/**
 * That a link of a server administrator chose the account's password (D-503 §12): who made it and when it was used, until the
 * person says they have read it. Whoever did not choose it does not know it and cannot change it in the settings, so the way
 * out is a reset by mail, or without one the people who run the server. A bar beside the connection's, and on the front door for
 * somebody in no workspace, since whoever holds such a link gets into the account and only its person can tell that it was not
 * them. What it says comes with `GET /api/me`; the server decides who is told.
 *
 * It is read out once, politely, since it stands above a page that nobody has asked anything of. Dismissed, it is gone at once,
 * and the focus goes on to the page; refused, it comes back and says why. The account's page still says it (`password-by-link.tsx`).
 */
import type { MeResponse, PasswordLinkNotice as Notice } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef } from 'react';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { forgetWithPerson } from '../../lib/page-person';
import { useAnnounce } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { focusUnder } from '../../ui/focus-home';
import { useToast } from '../../ui/toast';
import { notYouKey, ResetByMailLink } from '../password/not-you';
import { useSession } from '../session/session';
import { useWorkspaceIfAny } from './workspace';

/** The use that was read out: the frame is drawn anew with each workspace, and the notice is not heard again for it. */
let readOut: string | null = null;
forgetWithPerson(() => {
  readOut = null;
});

const useReadOutOnce = (usedAt: string, words: string): void => {
  const announce = useAnnounce();
  useEffect(() => {
    if (readOut === usedAt) return;
    readOut = usedAt;
    announce('polite', words);
  }, [announce, usedAt, words]);
};

const useDismiss = (notice: Notice): (() => Promise<void>) => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const paint = (change: (me: MeResponse) => MeResponse): void => {
    client.setQueryData<MeResponse>(keys.me, (me) => (me === undefined ? me : change(me)));
  };
  return async () => {
    // A read that began before would bring it back.
    await client.cancelQueries({ queryKey: keys.me });
    paint((me) => {
      const { passwordLinkNotice, ...rest } = me;
      // A later use, read since this one was drawn, still stands.
      return passwordLinkNotice?.usedAt === notice.usedAt ? rest : me;
    });
    try {
      await api.dismissPasswordLinkNotice(notice.usedAt);
    } catch (failure) {
      paint((me) => ({ passwordLinkNotice: notice, ...me }));
      show({ message: `${t('passwordLink.notice.failed')} ${describe(failure)}` });
    }
    // The read that was given up may have been to bring something else.
    void client.invalidateQueries({ queryKey: keys.me });
  };
};

const Standing = ({ notice }: { readonly notice: Notice }): React.JSX.Element => {
  const { t, format } = useI18n();
  const onDoor = useWorkspaceIfAny() === null;
  const dismiss = useDismiss(notice);
  const region = useRef<HTMLElement>(null);
  const earlierId = useId();
  const when = format.absolute(notice.usedAt);
  const said = [
    notice.madeBy === null
      ? t('passwordLink.bodyUnnamed', { when })
      : t('passwordLink.notice.body', { when, name: notice.madeBy }),
    t(notYouKey(notice.resetByMail)),
  ].join(' ');
  useReadOutOnce(notice.usedAt, said);
  const useOf = ({ usedAt, madeBy }: Notice['earlier'][number]): string => {
    const at = format.absolute(usedAt);
    return madeBy === null ? at : t('passwordLink.notice.earlierUse', { when: at, name: madeBy });
  };
  return (
    <section
      ref={region}
      aria-label={t('passwordLink.notice.region')}
      className={cn(
        'flex shrink-0 gap-x-4 gap-y-2 bg-accent-subtle px-4 py-2 text-label text-ink',
        // On the front door it stands in a card, where a bar has no width for its buttons beside its words.
        onDoor
          ? 'flex-col rounded-md'
          : 'items-center max-narrow:flex-col max-narrow:items-stretch',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span className="mt-1 shrink-0">
          <Icon name="lock" size="sm" />
        </span>
        <div className="min-w-0 break-words">
          <p className="text-pretty">{said}</p>
          {notice.earlier.length > 0 && (
            <div className="flex flex-wrap gap-x-4 text-ink-muted">
              <p id={earlierId}>{t('passwordLink.notice.earlier')}</p>
              {/* A line each at most, however long a name is, so that the page under it keeps its room on a phone. */}
              <ul aria-labelledby={earlierId} className="contents">
                {notice.earlier.map((use) => (
                  <li key={use.usedAt} className="max-w-full truncate">
                    {useOf(use)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {notice.resetByMail && <ResetByMailLink />}
        <Button
          variant={notice.resetByMail ? 'ghost' : 'secondary'}
          onClick={() => {
            // The button that was pressed goes with the notice.
            if (region.current !== null) focusUnder(region.current);
            void dismiss();
          }}
        >
          {t('passwordLink.notice.dismiss')}
        </Button>
      </div>
    </section>
  );
};

export const PasswordLinkNotice = (): React.JSX.Element | null => {
  const { passwordLinkNotice } = useSession();
  return passwordLinkNotice === undefined ? null : <Standing notice={passwordLinkNotice} />;
};
