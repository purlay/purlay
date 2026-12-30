/**
 * A rule of the server's that waits for Save (D-239, D-244): the choice kept on the page, what sends it, and the card's foot.
 * An arrow key moves a choice, and these rules touch everybody, so choosing sends nothing.
 */
import type { ServerPolicyRequest } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { SaveOutcome } from './page';
import { useServerClient } from './server-context';
import { useRefresh } from './server-parts';

export type Outcome = { readonly ok: boolean; readonly words: string } | null;

/** A rule as it stands on the page: what the server holds, or what was chosen in its place and waits for Save. */
export interface WaitingChoice<V> {
  readonly value: V;
  readonly waits: boolean;
  readonly choose: (value: V) => void;
  /** Back to what the server holds: the choice was saved, or is let go. */
  readonly settle: () => void;
}

export const useWaitingChoice = <V extends string | number | boolean | null>(
  held: V,
): WaitingChoice<V> => {
  const [chosen, setChosen] = useState<{ readonly value: V } | null>(null);
  const value = chosen === null ? held : chosen.value;
  return {
    value,
    waits: value !== held,
    choose: (next): void => {
      setChosen({ value: next });
    },
    settle: (): void => {
      setChosen(null);
    },
  };
};

/** One rule to send, and what to do once the server took it. */
export interface PolicyStep {
  readonly change: ServerPolicyRequest;
  readonly settle: () => void;
}

/** Sends the rules that wait, one after the other: the server takes one a request. A refused one stops the rest, and they wait on. */
export const usePolicySave = (
  savedWords: string,
): {
  readonly busy: boolean;
  readonly failure: unknown;
  readonly outcome: Outcome;
  /** Another choice was made: what was said of the last save goes. */
  readonly edited: () => void;
  readonly save: (steps: readonly PolicyStep[]) => Promise<void>;
} => {
  const client = useServerClient();
  const refresh = useRefresh();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const edited = (): void => {
    setFailure(null);
    setOutcome(null);
  };
  return {
    busy,
    failure,
    outcome,
    edited,
    save: async (steps): Promise<void> => {
      if (busy) return;
      setBusy(true);
      edited();
      try {
        for (const { change, settle } of steps) {
          await client.policy(change);
          await refresh(change);
          settle();
          // Whether the administrator is held back may have changed with it.
          await queries.invalidateQueries({ queryKey: keys.me });
        }
        setOutcome({ ok: true, words: savedWords });
      } catch (caught) {
        setFailure(caught);
      } finally {
        setBusy(false);
      }
    },
  };
};

/** The card's foot: that a choice waits, or what came of the last save, and the button that saves. */
export const PolicyFooter = ({
  waits,
  blocked = false,
  busy,
  outcome,
  onSave,
}: {
  readonly waits: boolean;
  /** Something else is asked first, with a button of its own. */
  readonly blocked?: boolean;
  readonly busy: boolean;
  readonly outcome: Outcome;
  readonly onSave: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <SaveOutcome
        outcome={waits ? { ok: true, words: t('settings.server.policy.waits') } : outcome}
      />
      <Button variant="primary" busy={busy} disabled={!waits || blocked} onClick={onSave}>
        {t('settings.server.policy.save')}
      </Button>
    </>
  );
};

/** What a waiting choice will do, and what a refused one was refused for, under the card's rules. */
export const PolicyNotes = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex flex-col items-start gap-3 px-6 pb-5 empty:hidden max-narrow:px-4">
    {children}
  </div>
);
