/**
 * What a worker's visit and a fact's consumer are handed to tell the rest of the build something (`MODULES.md` §4, D-283 §2, D-286):
 * the module's `notify`, `notifyMany` and `publishFact`, bound to its transaction, to the workspace the framework is acting for
 * and to the module they speak as. A request has these on `ModuleRouteDependencies`, with a person to act as; here nobody is acting, so the
 * workspace is the `WorkspaceScope` the framework handed out (`workspace-turn.ts`), a notice has no actor unless it names the
 * person whose earlier act it tells of, and a fact published
 * from a delivery says which fact it is a consequence of, which bounds the chain (`FACT_CHAIN_DEPTH_MAX`).
 *
 * The notices a seam writes are announced (counted, pushed, told to the person's tabs) only once the transaction has committed:
 * `inWorkspace` does it for a worker, the delivery for a consumer.
 */
import type { Static } from '@sinclair/typebox';
import {
  sql,
  workspaceGate,
  workspaceGateTried,
  type Executor,
  type RawBuilder,
  type Transaction,
} from '@purlay/db';
import type { FactDeclaration } from '@purlay/types';
import { publishFact } from '../outbox';
import { atomicallyOn } from '../transactions';
import { openWorkspace } from '../workspace-standing';
import { assertTurn } from '../workspace-turn';
import type { SharedFactContext } from './fact-publisher';
import type { NotificationSink, TurnNotice, WrittenNotice } from './notification-sink';
import type { WorkspaceScope } from './record-ref';

export interface WorkspaceSeam {
  /**
   * The module's notice to a member of the workspace: its own declared kind, with no actor unless it names the person whose
   * earlier act it tells of (`TurnNotice`); `undefined` when nobody is owed it.
   */
  readonly notify: (notice: TurnNotice) => Promise<WrittenNotice | undefined>;
  /**
   * `notify` for many notices at once, with every rule of `notify` for each, in the same few statements however many there are
   * (`notifyManyIn`): one for each person and subject, and the answer is what was written.
   */
  readonly notifyMany: (notices: readonly TurnNotice[]) => Promise<readonly WrittenNotice[]>;
  /** A fact of the module's own (`publishes`), written in this transaction; refused as any publish is, and past the chain's depth. */
  readonly publishFact: <Fact extends FactDeclaration>(
    fact: Fact,
    payload: Static<Fact['schema']>,
  ) => Promise<void>;
}

/** A seam over one transaction, and the notices it wrote, for whoever commits to announce. */
interface BoundSeam {
  readonly seam: WorkspaceSeam;
  readonly written: () => readonly WrittenNotice[];
}

export interface ModuleSeams {
  /** `causedBy` is the fact whose delivery this is, when one is. */
  readonly bind: (transaction: Transaction, turn: WorkspaceScope, causedBy?: string) => BoundSeam;
  readonly announce: NotificationSink['announce'];
}

export const moduleSeams = (
  producer: string,
  sink: NotificationSink,
  shared: SharedFactContext,
): ModuleSeams => ({
  announce: sink.announce,
  bind: (transaction, turn, causedBy): BoundSeam => {
    assertTurn(turn);
    const written: WrittenNotice[] = [];
    return {
      written: (): readonly WrittenNotice[] => written,
      seam: {
        notify: async (notice): Promise<WrittenNotice | undefined> => {
          const told = await sink.notifyIn(transaction, turn, notice);
          if (told !== undefined) written.push(told);
          return told;
        },
        notifyMany: async (notices): Promise<readonly WrittenNotice[]> => {
          const told = await sink.notifyManyIn(transaction, turn, notices);
          written.push(...told);
          return told;
        },
        publishFact: async (fact, payload): Promise<void> => {
          await publishFact(
            transaction,
            {
              ...shared,
              workspaceId: turn.workspaceId,
              producer,
              ...(causedBy === undefined ? {} : { causedBy }),
            },
            fact,
            payload,
          );
        },
      },
    };
  },
});

const refuse = (): never => {
  throw new Error('this process has no seams: notify, notifyMany and publishFact are not wired');
};

/** The seam of a delivery or a visit in a process with none wired (a test of one module's pieces): every call is refused, loudly. */
export const noSeam: WorkspaceSeam = { notify: refuse, notifyMany: refuse, publishFact: refuse };

export const noSeams: ModuleSeams = {
  announce: () => Promise.resolve(),
  bind: () => ({ written: () => [], seam: noSeam }),
};

/**
 * Takes the workspace's gate and says whether it still stands open: it was listed before the visit, and may have been suspended
 * since (D-569). The gate is tried in a first statement and waited for where somebody has it alone (`throughGate` of
 * `modules/auth/person-locks`, which the platform cannot import). The answer is always a statement of its own after it: one
 * statement reads one snapshot, taken before the gate was got, and a suspension committed between the two is not in it.
 */
const openBehindGate = async (transaction: Transaction, workspaceId: string): Promise<boolean> => {
  const ask = async (gate: RawBuilder<boolean>): Promise<boolean> =>
    (await transaction
      .selectFrom('workspaces')
      .select('id')
      .where('id', '=', workspaceId)
      .where(openWorkspace())
      .where(gate)
      .executeTakeFirst()) !== undefined;
  if (!(await ask(workspaceGateTried(workspaceId))))
    await workspaceGate(workspaceId, 'with others').execute(transaction);
  return await ask(sql<boolean>`true`);
};

/**
 * Runs `work` in one transaction of `database` for the workspace of `turn`, behind its gate as everybody at work there
 * (`workspace-gate.ts` of the database package), with the module's seam over it, and announces the notices it wrote once that transaction has committed (and not at all if it did not).
 * Where the workspace is no longer open, `work` is not run and the answer is `undefined`.
 */
export const inWorkspace = async <T>(
  seams: ModuleSeams,
  database: Executor,
  turn: WorkspaceScope,
  work: (transaction: Transaction, seam: WorkspaceSeam) => Promise<T>,
): Promise<T | undefined> => {
  let told: readonly WrittenNotice[] = [];
  const result = await atomicallyOn(database)(async (transaction) => {
    const bound = seams.bind(transaction, turn);
    if (!(await openBehindGate(transaction, turn.workspaceId))) return undefined;
    const done = await work(transaction, bound.seam);
    told = bound.written();
    return done;
  });
  await seams.announce(told);
  return result;
};
