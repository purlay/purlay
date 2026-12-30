/**
 * What each of Administration → Server's connections does with what is typed in it (D-179 §4.8): tried before it is kept, in one
 * call, with the form open until the try works. Left by accident it is there again (D-520), but for its secrets, which no form
 * here names among what it keeps.
 *
 * No frame tells the page of another administrator's change, so what is saved is read once more as Save is pressed. Where it is
 * another by then nothing is tried: what is typed goes together as one, and half of it would be theirs.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ProbeResult, ServerSettingsAnswer, ServerSettingsView } from '@purlay/types';
import { useBegunForm, type BegunFields, type BegunForm } from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { SERVER_SETTINGS_KEY, useServerClient } from './server-context';
import { useRefresh } from './server-parts';

/** What became of the last change, in words: shown quiet when it went well. */
type Outcome = { readonly ok: boolean; readonly words: string } | null;

interface Connecting {
  readonly ask: () => Promise<ProbeResult>;
  /** What the server holds once the try has worked: its public part alone. */
  readonly connected: () => Partial<ServerSettingsView>;
  readonly words: string;
}

interface Connection<Fields> {
  readonly begun: BegunFields<Fields>;
  readonly editing: boolean;
  readonly busy: boolean;
  readonly failed: Extract<ProbeResult, { ok: false }> | null;
  readonly failure: unknown;
  readonly outcome: Outcome;
  /** Whether disconnecting it is being asked about. */
  readonly asking: boolean;
  readonly setAsking: (asking: boolean) => void;
  readonly start: () => void;
  /** A change to what the try is made with: what the last one came to is no longer about it. */
  readonly change: (patch: Partial<Fields>) => void;
  /** What the last call came to is not shown any more. */
  readonly forget: () => void;
  /** Empties the form of what the person typed. */
  readonly clear: () => void;
  /** `null` where the form stands open by itself. */
  readonly cancel: (() => void) | null;
  readonly save: (connecting: Connecting) => void;
  /** One call at a time, its failure said in the form. */
  readonly run: (work: () => Promise<void>) => Promise<void>;
  readonly disconnected: (words: string) => void;
}

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export const useConnection = <Fields extends object>(
  form: BegunForm<Fields>,
  {
    view,
    channel,
    fieldsOf,
  }: {
    readonly view: ServerSettingsAnswer;
    readonly channel: ServerSettingsAnswer['needsReentry'][number];
    /** What the form opens with over these settings, its secrets empty. */
    readonly fieldsOf: (settings: ServerSettingsView) => Fields;
  },
): Connection<Fields> => {
  const { t } = useI18n();
  const { user } = useSession();
  const client = useServerClient();
  const queries = useQueryClient();
  const refresh = useRefresh();
  const now = fieldsOf(view.settings);
  const begun = useBegunForm(form, { userId: user.id, about: 'server', now });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [asking, setAsking] = useState(false);
  const lost = view.needsReentry.includes(channel);

  const forget = (): void => {
    setResult(null);
    setFailure(null);
  };
  const clear = (): void => {
    begun.clear();
    forget();
  };
  const run = async (work: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (caught) {
      setFailure(caught);
    } finally {
      setBusy(false);
    }
  };

  return {
    begun,
    editing: open || lost,
    busy,
    failed: result !== null && !result.ok ? result : null,
    failure,
    outcome,
    asking,
    setAsking,
    start: (): void => {
      forget();
      setOutcome(null);
      setOpen(true);
    },
    change: (patch): void => {
      begun.change(patch);
      setResult(null);
    },
    forget,
    clear,
    cancel: lost
      ? null
      : (): void => {
          setOpen(false);
          clear();
        },
    save: ({ ask, connected, words }): void => {
      void run(async () => {
        setOutcome(null);
        const against = begun.press();
        const fresh = await queries.query({
          queryKey: SERVER_SETTINGS_KEY,
          queryFn: async ({ signal }) => await client.settings(signal),
          staleTime: 0,
        });
        if (!same(fresh.settings[channel], view.settings[channel])) {
          setOutcome({ ok: false, words: t('begun.notSaved') });
          return;
        }
        const sending = against(now);
        const value = await ask();
        setResult(value);
        if (!value.ok) return;
        const saved = connected();
        sending.saved(
          Object.keys(now) as (keyof Fields & string)[],
          fieldsOf({ ...fresh.settings, ...saved }),
        );
        setOpen(false);
        setOutcome({ ok: true, words });
        await refresh(saved);
      });
    },
    run,
    disconnected: (words): void => {
      setOpen(false);
      begun.clear();
      setOutcome({ ok: true, words });
    },
  };
};
