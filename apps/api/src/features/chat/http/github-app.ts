/**
 * The GitHub App's deliveries over HTTP (D-246, `API.md` §7): the App's one address, which chat receives. The
 * installation, a person's authorization and GitHub's callback are the core's routes (`ingress/http/routes/
 * github-app-routes.ts`, D-461); the App is the settings' as this request pinned them.
 */
import { Elysia, type AnyElysia } from 'elysia';
import type { ChatRouteDependencies } from './dependencies';
import type { GitHubWiring } from './wiring';
import type { GitHubIssueRouteDependencies } from './github-issues';
import { limitKeyFor } from '../../../platform/client-key';
import { clientAddress, peerOf } from '../../../ingress/http/client-address';
import {
  receiveAppDelivery,
  requireAppAddress,
  type AppOutcome,
} from '../integrations/github-app-webhook';
import { AppError } from '../../../platform/errors';
import { DELIVERIES_AT_ONCE, DELIVERY_READ_MS, readWithin } from './webhooks';

export interface AppWebhookRouteDependencies extends GitHubIssueRouteDependencies {
  /** Whether this address may knock once more: the feeds' bucket, before anything is looked at. */
  readonly mayKnock: (address: string) => Promise<boolean>;
  /** This node's count of deliveries being read, shared with the feeds' address. */
  readonly inFlight: { count: number };
  readonly deadline: (ms: number) => Promise<void>;
}

const busy = (): AppError =>
  new AppError({ code: 'RATE_LIMITED', message: 'Too many deliveries. Slow down.' });

/**
 * `POST /api/webhooks/github-app` — the App's deliveries. As a feed's address (`webhooks.ts`): the address
 * spends its bucket, a node reads a few at once, each within a deadline; and without an App there is no such
 * address.
 */
export const receiveAppWebhook = async (
  dependencies: AppWebhookRouteDependencies,
  request: Request,
  address: string,
): Promise<AppOutcome> => {
  const { mayKnock, inFlight, log, deadline } = dependencies;
  if (!(await mayKnock(address))) {
    log.warn('github app delivery', { outcome: 'knocked_too_often' });
    throw busy();
  }
  requireAppAddress(dependencies.app);
  if (inFlight.count >= DELIVERIES_AT_ONCE) {
    log.warn('github app delivery', { outcome: 'node_busy' });
    throw busy();
  }
  inFlight.count += 1;
  try {
    const body = await readWithin(request, deadline(DELIVERY_READ_MS));
    return await receiveAppDelivery(dependencies, {
      signature: request.headers.get('x-hub-signature-256'),
      event: request.headers.get('x-github-event'),
      deliveryId: request.headers.get('x-github-delivery'),
      body,
    });
  } finally {
    inFlight.count -= 1;
  }
};

/** The routes of this file, as the plugin chat's slot supplies (D-280). */
export const githubAppRoutes = (context: ChatRouteDependencies, wiring: GitHubWiring): AnyElysia =>
  new Elysia().post(
    '/api/webhooks/github-app',
    async ({ request, server }) => {
      const outcome = await receiveAppWebhook(
        {
          ...wiring.githubIssues(),
          mayKnock: async (address) => await wiring.knocks.consume(address),
          inFlight: wiring.delivering,
          deadline: async (ms) => {
            await Bun.sleep(ms);
          },
        },
        request,
        limitKeyFor(
          clientAddress(peerOf(server, request), request.headers, context.config.TRUST_PROXY),
        ),
      );
      return { outcome };
    },
    // The signature is over the bytes as sent, so the handler reads them, unparsed (D-134 §4).
    { parse: 'none' },
  );
