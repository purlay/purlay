/** The change of a person's own address (D-565): asked for and given up by its person, shown and done by the link's holder. */
import { Elysia, type AnyElysia } from 'elysia';
import type { Network } from '../../../platform/client-key';
import type { EmailChangeAskDependencies } from '../../../modules/users/email-change';
import { networkOf, type PeerSource } from '../client-address';
import {
  askForEmailChange,
  confirmMyEmailChange,
  giveUpMyEmailChange,
  previewMyEmailChange,
} from '../email-change';
import type { RouteContext } from '../route-context';

export const emailChangeRoutes = (
  { dependencies }: RouteContext,
  later: EmailChangeAskDependencies['later'],
): AnyElysia => {
  const network = (request: Request, server: PeerSource | null): Network =>
    networkOf(request, server, dependencies.config.TRUST_PROXY);
  return new Elysia()
    .post('/api/me/email-change', async ({ request, server, body, set }) => {
      await askForEmailChange({ ...dependencies, later }, request, body, network(request, server));
      set.status = 202;
      return null;
    })
    .delete('/api/me/email-change', async ({ request, set }) => {
      await giveUpMyEmailChange(dependencies, request);
      set.status = 204;
      return null;
    })
    .post(
      '/api/auth/email-change/preview',
      async ({ request, server, body }) =>
        await previewMyEmailChange(dependencies, request, body, network(request, server)),
    )
    .post('/api/auth/email-change/confirm', async ({ request, server, body, set }) => {
      await confirmMyEmailChange(dependencies, request, body, network(request, server));
      set.status = 204;
      return null;
    });
};
