/** Puts `session-order.ts` between the tests and the driver: a statement that breaks the order is refused before it is sent. */
import pg from 'pg';
import { actOf, followStatement, watchStatement, watchTransaction } from './session-order';

const HOW =
  'What a person does takes their session before anything else: open its transaction with `atomicallyAs`, or with ' +
  '`atomicallyIn` for what is done in a workspace, which takes its gate too (the API’s `modules/auth/sessions`). A job or a ' +
  'fact’s consumer takes the gate with `holdWorkspace` (`modules/auth/person-locks`) before anything there. A job, or a ' +
  'service a test calls by itself after a request, runs in `withoutRequest`.';

type Query = (...given: readonly unknown[]) => unknown;

/** The statement and its parameters, in either of the shapes the driver takes; a cursor or a stream has none. */
const statementOf = (
  first: unknown,
  second: unknown,
): { readonly text: string; readonly values: readonly unknown[] } | undefined => {
  if (typeof first === 'string')
    return { text: first, values: Array.isArray(second) ? second : [] };
  if (typeof first !== 'object' || first === null || !('text' in first)) return undefined;
  if (typeof first.text !== 'string') return undefined;
  const values = 'values' in first && Array.isArray(first.values) ? first.values : second;
  return { text: first.text, values: Array.isArray(values) ? values : [] };
};

export const watchSessionOrder = (): void => {
  const client = pg.Client.prototype as unknown as { query: Query };
  const { query } = client;
  const open = new WeakMap<object, ReturnType<typeof watchTransaction>>();
  client.query = function (this: object, ...given: readonly unknown[]): unknown {
    const statement = statementOf(given[0], given[1]);
    if (statement !== undefined) {
      const { text, values } = statement;
      if (/^\s*(?:begin|start transaction)\b/i.test(text)) open.set(this, watchTransaction());
      else if (/^\s*(?:commit|rollback)\s*;?\s*$/i.test(text)) open.delete(this);
      else {
        const wrong = followStatement(actOf(open.get(this) ?? watchStatement()), text, values);
        if (wrong !== undefined) throw new Error(`${wrong}. ${HOW}`);
      }
    }
    return query.apply(this, [...given]);
  };
};
