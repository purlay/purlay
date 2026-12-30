/** Connecting a repository to a channel: which one, and what of it is heard (D-134). */
import { useId, useRef, useState } from 'react';
import {
  GITHUB_FEED_EVENTS,
  GITHUB_REPOSITORY_PATTERN,
  type CreatedGitHubFeed,
  type GitHubFeedEventName,
} from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { connectionDraft } from '../../settings/connection-keeping';

/** `CreateGitHubFeedRequest`'s rule, so the common slip is answered before a round trip. */
const REPOSITORY = new RegExp(GITHUB_REPOSITORY_PATTERN);

/** A repository begun and not connected, by channel (D-520); its secret is shown once, when it is connected, and never kept. */
const NEW_FEED = connectionDraft<{
  readonly repository: string;
  readonly events: readonly GitHubFeedEventName[];
}>({ repository: 'text', events: 'choice' });
const EMPTY = { repository: '', events: ['push' as const] };

export const NewGitHubFeed = ({
  channelId,
  onFailure,
  onMade,
}: {
  readonly channelId: string;
  /** What went wrong that is not the repository's name, said on the card; null as it is tried again. */
  readonly onFailure: (words: string | null) => void;
  readonly onMade: (feed: CreatedGitHubFeed) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const begun = useBegunDraft(NEW_FEED, {
    userId: useSession().user.id,
    about: channelId,
    empty: EMPTY,
  });
  const { repository, events } = begun.draft;
  const repositoryField = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const connect = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const wanted = repository.trim();
    if (!REPOSITORY.test(wanted)) {
      setInvalid(true);
      return;
    }
    if (events.length === 0) {
      setInvalid(false);
      onFailure(t('feeds.noEvents'));
      return;
    }
    setBusy(true);
    setInvalid(false);
    onFailure(null);
    const making = begun.press();
    try {
      const feed = await api.connectGitHubFeed(channelId, {
        repository: wanted,
        events: [...events],
      });
      making.made({ next: true });
      await onMade(feed);
    } catch (failure) {
      onFailure(`${t('feeds.connectFailed')} ${describe(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      id={useId()}
      className="flex flex-col gap-4 border-t-hairline border-border-subtle pt-4"
      onSubmit={(event) => {
        void connect(event);
      }}
    >
      <TextField
        ref={repositoryField}
        label={t('feeds.repository')}
        hint={t('feeds.repositoryHint')}
        value={repository}
        autoComplete="off"
        spellCheck={false}
        {...(invalid ? { error: t('feeds.invalidRepository') } : {})}
        onChange={(event) => {
          begun.change({ repository: event.target.value });
        }}
      />
      <BegunNotice
        back={begun.back}
        notKept={begun.notKept.map(() => t('feeds.repository'))}
        onClear={() => {
          begun.clear();
          setInvalid(false);
          onFailure(null);
          repositoryField.current?.focus();
        }}
      />
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-label text-ink">{t('feeds.events')}</legend>
        {GITHUB_FEED_EVENTS.map((name) => (
          <label key={name} className="flex items-start gap-2 text-body text-ink">
            <Checkbox
              checked={events.includes(name)}
              onChange={(event) => {
                begun.change({
                  events: event.target.checked
                    ? GITHUB_FEED_EVENTS.filter((each) => each === name || events.includes(each))
                    : events.filter((each) => each !== name),
                });
              }}
            />
            {t(`feeds.event.${name}`)}
          </label>
        ))}
      </fieldset>
      <div className="flex justify-end">
        <Button type="submit" busy={busy}>
          {t('feeds.connect')}
        </Button>
      </div>
    </form>
  );
};
