import { useFeedPorts } from '../channel/feed-ports';
import { useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { messageId, SAVED_SEARCH_NAME_MAX, type SearchCriteria } from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { keys } from '../../../data/keys';
import { useDescribeFailure } from '../../../data/failure';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { useRoute } from '../../../router/router-provider';
import { searchHref } from '../../../router/routes';
import { Icon } from '../../../components/icon';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { PRESS_AREA } from '../../../ui/press-area';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';

interface NewSearch {
  readonly name: string;
  /**
   * What its last press was for, and the id it went under: the same search saved again after a lost answer goes under it, so
   * it is there once; another one never does, for it would be written over the first.
   */
  readonly asked: { readonly id: string; readonly search: string } | null;
}

/** A search's name begun and not saved, by workspace (D-520). */
const NEW_SEARCH = begunDraft<NewSearch>({
  keeps: ['name', 'asked'],
  typed: ({ name = '' }) => name.trim() !== '',
});
const EMPTY: NewSearch = { name: '', asked: null };

const SaveSearchForm = ({
  criteria,
  busy,
  run,
  onCleared,
}: {
  readonly criteria: SearchCriteria;
  readonly busy: boolean;
  readonly run: (action: () => Promise<unknown>) => Promise<void>;
  /** The words went: what was said of them goes too. */
  readonly onCleared: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useApi();
  const ports = useFeedPorts();
  const begun = useBegunDraft(NEW_SEARCH, {
    userId: useSession().user.id,
    about: workspace.id,
    empty: EMPTY,
  });
  const { name, asked } = begun.draft;
  const field = useRef<HTMLInputElement>(null);
  const save = async (): Promise<void> => {
    const search = JSON.stringify(criteria);
    const id = asked?.search === search ? asked.id : messageId(ports.clock.now());
    begun.change({ asked: { id, search } });
    const making = begun.press();
    await api.saveSearch(workspace.id, id, { name: name.trim(), query: criteria });
    making.made({ next: true });
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void run(save);
      }}
    >
      <div className="min-w-0 flex-1">
        <TextField
          ref={field}
          disabled={busy}
          label={t('search.saveName')}
          maxLength={SAVED_SEARCH_NAME_MAX}
          required
          value={name}
          onChange={(event) => {
            begun.change({ name: event.target.value });
          }}
        />
      </div>
      <Button type="submit" busy={busy}>
        {t('search.save')}
      </Button>
      <BegunNotice
        back={begun.back}
        className="w-full"
        onClear={() => {
          begun.clear();
          onCleared();
          field.current?.focus();
        }}
      />
    </form>
  );
};

export const SavedSearches = ({
  criteria,
  active,
}: {
  readonly criteria: SearchCriteria;
  readonly active: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const query = useInfiniteQuery({
    queryKey: keys.savedSearches(workspace.id),
    queryFn: ({ pageParam, signal }) => api.savedSearches(workspace.id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open,
  });
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await client.invalidateQueries({ queryKey: keys.savedSearches(workspace.id) });
    } catch (failure) {
      setError(describe(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-3" aria-label={t('search.saved')}>
      {/* Drawn as the disclosures in the form above are (`ui/disclosure`), from the column's edge: a button,
          not a `<details>`, because opening it is what fetches the list. */}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
        className={cn(
          'flex w-fit items-center gap-1 rounded-sm py-1 text-label text-ink-muted transition-colors duration-hover ease-standard hover:text-ink',
          PRESS_AREA,
        )}
      >
        <Icon name={open ? 'collapse' : 'expand'} size="sm" />
        {t('search.saved')}
      </button>
      {open && (
        <>
          {active && (
            <SaveSearchForm
              criteria={criteria}
              busy={busy}
              run={run}
              onCleared={() => {
                setError('');
              }}
            />
          )}
          {error !== '' && (
            <p role="alert" className="text-label text-danger-text">
              {error}
            </p>
          )}
          {query.isPending && (
            <p role="status" className="text-label text-ink-muted">
              {t('common.loading')}
            </p>
          )}
          {/* What went wrong beside the way to try again: a Retry alone did not say what failed. */}
          {query.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-label text-danger-text">{describe(query.error)}</p>
              <Button
                variant="secondary"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {t('common.retry')}
              </Button>
            </div>
          )}
          {query.isSuccess && query.data.pages.every((page) => page.data.length === 0) && (
            <p className="text-label text-ink-muted">{t('search.noSaved')}</p>
          )}
          <ul className="flex flex-col gap-2">
            {query.data?.pages
              .flatMap((page) => page.data)
              .map((saved) => (
                <li key={saved.id} className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 break-words text-left text-body text-accent-text hover:underline"
                    onClick={() => {
                      const { q, channelId, senderId, ...filters } = saved.query;
                      navigate(
                        searchHref(workspace.slug, q, channelId ?? null, senderId ?? null, filters),
                      );
                    }}
                  >
                    {saved.name}
                  </button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    aria-label={t('search.removeNamed', { name: saved.name })}
                    onClick={() => {
                      void run(() => api.deleteSearch(workspace.id, saved.id));
                    }}
                  >
                    {t('search.remove')}
                  </Button>
                </li>
              ))}
          </ul>
          {query.hasNextPage && (
            <Button
              variant="secondary"
              className="self-start"
              busy={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('search.more')}
            </Button>
          )}
        </>
      )}
    </section>
  );
};
