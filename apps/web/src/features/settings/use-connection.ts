/**
 * What each of Administration → Server's connections does with what is typed in it (D-179 §4.8): tried before it is kept, in one
 * call, with the form open until the try works. Left by accident it is there again (D-520), but for its secrets, which no form
 * here names among what it keeps.
 *
 * No frame tells the page of another administrator's change, so what is saved is read once more as Save is pressed. Where it is
 * another than the words were begun over nothing is tried until the next press: what is typed goes together as one, and half of
 * it would be theirs. What the person's own save made of it, its answer lost, is no news to them.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { ProbeResult, ServerSettingsAnswer, ServerSettingsView } from '@purlay/types';
import { useBegunForm, type BegunFields, type BegunForm } from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { connectionForm, type ConnectionFieldKind } from './connection-keeping';
import { SERVER_SETTINGS_KEY, useServerClient } from './server-context';
import { useRefresh } from './server-parts';

type Channel = ServerSettingsAnswer['needsReentry'][number];

/** What the words were begun over: each state the person knows of, and each that was shown to them since as Save was pressed. */
interface Over {
  readonly known: readonly unknown[];
  readonly seen: readonly unknown[];
}
type Kept<Fields> = Fields & { readonly over: Over | null };
type NameOf<Fields> = keyof Fields & string;

/** The form of one of the server's connections, made once beside its card: what each of its fields is. */
export const serverConnection = <Fields extends object>(
  kinds: Readonly<Record<NameOf<Fields>, ConnectionFieldKind>>,
): BegunForm<Kept<Fields>> => connectionForm<Kept<Fields>>({ ...kinds, over: 'choice' });

/** What became of the last change, in words: shown quiet when it went well. */
type Outcome = { readonly ok: boolean; readonly words: string } | null;

interface Connecting {
  readonly ask: () => Promise<ProbeResult>;
  /** What the server holds once the try has worked: its public part alone. */
  readonly connected: () => Partial<ServerSettingsView>;
  readonly words: string;
}

interface Connection<Fields, Name extends Channel> {
  readonly begun: Pick<BegunFields<Fields>, 'values' | 'back' | 'meanwhile' | 'notKept'>;
  /** Whether a `part` of what is saved, one the form shows in no field, is another than the words were begun over. */
  readonly moved: (part: (saved: ServerSettingsView[Name]) => unknown) => boolean;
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
  /** A change to what no try looks at. */
  readonly write: (patch: Partial<Fields>) => void;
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

/** What was begun in the form, held with the state it was begun over. */
const useBegunOver = <Fields extends object, Name extends Channel>(
  form: BegunForm<Kept<Fields>>,
  {
    view,
    channel,
    now,
  }: { readonly view: ServerSettingsAnswer; readonly channel: Name; readonly now: Fields },
): {
  readonly begun: BegunFields<Kept<Fields>>;
  readonly over: Over;
  readonly names: readonly NameOf<Fields>[];
  readonly keepOver: (next: Over) => void;
  readonly write: (patch: Partial<Fields>) => void;
  readonly shown: Connection<Fields, Name>['begun'];
  readonly moved: Connection<Fields, Name>['moved'];
} => {
  const { user } = useSession();
  const names = Object.keys(now) as NameOf<Fields>[];
  const begun = useBegunForm(form, {
    userId: user.id,
    about: 'server',
    now: { ...now, over: null },
  });
  const { over: heldOver, ...values } = begun.values;
  const over: Over = heldOver ?? { known: [view.settings[channel]], seen: [] };
  const isOwn = (name: string): name is NameOf<Fields> => name !== 'over';
  const keepOver = (next: Over): void => {
    begun.change({ over: next } as Partial<Kept<Fields>>);
  };
  const write = (patch: Partial<Fields>): void => {
    begun.change({ ...patch, over } as Partial<Kept<Fields>>);
    const next = { ...values, ...patch } as Fields;
    // Taken back whole: nothing is begun over anything.
    if (names.every((name) => same(next[name] ?? '', now[name] ?? ''))) begun.clear(['over']);
  };
  return {
    begun,
    over,
    names,
    keepOver,
    write,
    shown: {
      values: values as unknown as Fields,
      back: begun.back,
      meanwhile: begun.meanwhile.filter(isOwn),
      notKept: begun.notKept.filter(isOwn),
    },
    moved: (part) =>
      !over.known.some((saved) =>
        same(part(saved as ServerSettingsView[Name]), part(view.settings[channel])),
      ),
  };
};

export const useConnection = <Fields extends object, Name extends Channel>(
  form: BegunForm<Kept<Fields>>,
  {
    view,
    channel,
    fieldsOf,
  }: {
    readonly view: ServerSettingsAnswer;
    readonly channel: Name;
    /** What the form opens with over these settings, its secrets empty. */
    readonly fieldsOf: (settings: ServerSettingsView) => Fields;
  },
): Connection<Fields, Name> => {
  const { t } = useI18n();
  const client = useServerClient();
  const queries = useQueryClient();
  const refresh = useRefresh();
  const now = fieldsOf(view.settings);
  const { begun, over, names, keepOver, write, shown, moved } = useBegunOver(form, {
    view,
    channel,
    now,
  });
  const { values } = shown;
  /** A save of which no answer came: what it was made from, and what is saved if the server took it. */
  const unanswered = useRef<{ readonly values: unknown; readonly saved: unknown } | null>(null);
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
    begun: shown,
    moved,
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
      write(patch);
      setResult(null);
    },
    write,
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
        const saved = connected();
        const mine = saved[channel];
        // Known from before it is sent: its answer may be lost, or come once the page was left.
        const known = { ...over, known: [...over.known, mine] };
        keepOver(known);
        const against = begun.press();
        const fresh = await queries.query({
          queryKey: SERVER_SETTINGS_KEY,
          queryFn: async ({ signal }) => await client.settings(signal),
          staleTime: 0,
        });
        const theirs = fresh.settings[channel];
        if (![...known.known, ...known.seen].some((state) => same(state, theirs))) {
          keepOver({ ...known, seen: [...known.seen, theirs] });
          setOutcome({ ok: false, words: t('begun.notSaved') });
          return;
        }
        const sending = against({ ...now, over: null });
        const taken = async (): Promise<void> => {
          unanswered.current = null;
          sending.saved([...names, 'over'] as NameOf<Kept<Fields>>[], savedAs);
          setOpen(false);
          setOutcome({ ok: true, words });
          await refresh(saved);
        };
        const savedAs = {
          ...fieldsOf({ ...fresh.settings, ...saved }),
          over: null,
        } as Kept<Fields>;
        const last = unanswered.current;
        if (last !== null && same(last.values, values) && same(last.saved, theirs)) {
          await taken();
          return;
        }
        // Where it changes nothing that is shown, a secret alone, nobody can tell afterwards whether it was taken.
        unanswered.current = same(theirs, mine) ? null : { values, saved: mine };
        sending.partly(savedAs);
        const value = await ask();
        unanswered.current = null;
        setResult(value);
        if (value.ok) await taken();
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
