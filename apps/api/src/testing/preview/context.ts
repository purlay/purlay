/**
 * What every seeder of the preview shares: the in-process application it drives with real `Request`s, the clock it moves (the seed is
 * the server's clock, as the demo seed is, so every time on the screen is one it chose), the people and workspaces made so far, and the
 * lines of the summary the harness prints.
 *
 * The application is built as `cli/demo-seed.ts` builds its own: the scratch server's secret, so a cookie made here is one the
 * served API resolves, and budgets no client would get, since the seed is not a client to rate-limit.
 */
import type { Executor } from '@purlay/db';
import { isTransaction } from '@purlay/db';
import { composition } from '../../composition';
import { createApp } from '../../ingress/http/app';
import { demoSecret } from '../../cli/demo-seed';
import { createAuth } from '../../modules/auth/better-auth';
import { issueSession } from '../../modules/auth/sessions';
import { nobodyActive } from '../../platform/attention';
import type { Clock } from '../../platform/clock';
import type { Config } from '../../platform/config';
import { SESSION_COOKIE } from '../../platform/cookies';
import { createLogger } from '../../platform/logging';
import { storeFor } from '../../platform/storage';
import { inProcessEventBus } from '../../realtime/bus';

const SESSION_DAYS = 30;
const ROOMY = { perSecond: 100_000, burst: 1_000_000 } as const;

interface PreviewPerson {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  /** The session the seed's own requests carry. */
  readonly cookie: string;
}

interface PreviewWorkspace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** What the viewer sees there, for the printed summary. */
  readonly shows: string;
}

/** What a route answered: the status, the error's `code` when it refused, and the parsed body. */
interface Answer {
  readonly status: number;
  readonly code: string | null;
  readonly body: unknown;
}

/** One hostile or over-the-limit request the API must refuse, and what it answered. */
interface Refusal {
  readonly what: string;
  readonly status: number;
  readonly code: string | null;
}

export interface PreviewContext {
  readonly database: Executor;
  readonly config: Config;
  /** The seed's clock: every request is judged at the instant it was moved to. */
  readonly clock: Clock;
  readonly at: (instant: Date) => void;
  /** People by username; the demo's viewer `dogancan` is among them. */
  readonly people: Map<string, PreviewPerson>;
  readonly workspaces: Map<string, PreviewWorkspace>;
  readonly refusals: Refusal[];
  /** Lines the harness prints after the counts. */
  readonly notes: string[];
  /** A request as `username`, which answers whatever the API answered. */
  readonly call: (
    username: string,
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<Answer>;
  /** The same, for a request that must succeed: anything else stops the seed with what the API said. */
  readonly expectOk: (
    username: string,
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<unknown>;
  /** A session issued now by the seed's clock, as the routes that ask for a recent sign-in need. */
  readonly freshCookie: (userId: string) => Promise<string>;
}

const quiet = (): void => undefined;

export const previewContext = (input: {
  readonly database: Executor;
  readonly config: Config;
  readonly start: Date;
}): PreviewContext => {
  const { database, config } = input;
  let current = input.start;
  const clock: Clock = { now: (): Date => new Date(current) };
  const secret = demoSecret();
  const log = createLogger({ level: 'silent' });
  const app = createApp({
    auth: createAuth({
      database,
      baseUrl: config.APP_URL,
      secret,
      log,
      settings: { github: undefined, oidc: undefined, google: undefined, signUp: 'invite-only' },
      githubUrls: { web: config.GITHUB_URL, api: config.GITHUB_API_URL },
      sessionTtlDays: config.SESSION_TTL_DAYS,
      bus: inProcessEventBus(quiet, log),
      clock,
      checkSchema: !isTransaction(database),
    }),
    config,
    workspaceCreators: () => Promise.resolve({ kind: 'anyone' }),
    database,
    clock,
    log,
    storage: storeFor(config),
    exportRunner: quiet,
    personalExportRunner: quiet,
    attention: nobodyActive,
    composition,
    rateBudgets: { auth: ROOMY, writes: ROOMY, costlyReads: ROOMY },
  });
  const people = new Map<string, PreviewPerson>();

  const call = async (
    username: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> => {
    const person = people.get(username);
    if (person === undefined) throw new Error(`the preview has nobody called ${username}`);
    const response = await app.handle(
      new Request(`${config.APP_URL}${path}`, {
        method,
        headers: {
          cookie: person.cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    const parsed = text === '' ? null : (JSON.parse(text) as unknown);
    const code =
      response.ok || parsed === null || typeof parsed !== 'object'
        ? null
        : ((parsed as { error?: { code?: string } }).error?.code ?? null);
    return { status: response.status, code, body: parsed };
  };

  return {
    database,
    config,
    clock,
    at: (instant): void => {
      current = instant;
    },
    people,
    workspaces: new Map(),
    refusals: [],
    notes: [],
    call,
    expectOk: async (username, method, path, body): Promise<unknown> => {
      const answer = await call(username, method, path, body);
      if (answer.status >= 400) {
        throw new Error(
          `${method} ${path} as ${username} answered ${String(answer.status)}: ${JSON.stringify(answer.body)}`,
        );
      }
      return answer.body;
    },
    freshCookie: async (userId): Promise<string> => {
      const { token } = await issueSession(database, clock, secret, userId, SESSION_DAYS);
      return `${SESSION_COOKIE}=${token}`;
    },
  };
};

/** One feature's part of the preview world, run in order over the shared context. */
export type PreviewSeeder = (context: PreviewContext) => Promise<void>;
