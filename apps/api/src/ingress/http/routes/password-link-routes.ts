/**
 * An administrator's link to choose a password (D-503): the console makes, lists and withdraws one, and whoever holds it
 * opens and uses it. The two under `/auth/` are Purlay's own: a whole path wins over the sign-in library's `/auth/*`.
 */
import { Elysia, type AnyElysia } from 'elysia';
import type { Network } from '../../../platform/client-key';
import { networkOf, type PeerSource } from '../client-address';
import {
  addPerson,
  consumeLink,
  deletePasswordLink,
  makeAccountPasswordLink,
  previewLink,
  readPasswordLinks,
  type PasswordLinkRouteDependencies,
} from '../password-links';
import type { RouteContext } from '../route-context';

export const passwordLinkRoutes = ({ dependencies, sockets }: RouteContext): AnyElysia => {
  const links: PasswordLinkRouteDependencies = { ...dependencies, bus: sockets.bus };
  const network = (request: Request, server: PeerSource | null): Network =>
    networkOf(request, server, dependencies.config.TRUST_PROXY);

  return new Elysia()
    .post('/api/server/users/:userId/password-link', async ({ request, params, body, set }) => {
      const made = await makeAccountPasswordLink(links, request, params.userId, body);
      set.status = 201;
      return made;
    })
    .post('/api/server/people', async ({ request, body, set }) => {
      const made = await addPerson(links, request, body);
      set.status = 201;
      return made;
    })
    .get(
      '/api/server/password-links',
      async ({ request }) => await readPasswordLinks(links, request),
    )
    .delete('/api/server/password-links/:linkId', async ({ request, params, set }) => {
      await deletePasswordLink(links, request, params.linkId);
      set.status = 204;
      return '';
    })
    .post(
      '/auth/password-link/preview',
      async ({ request, body, server }) => await previewLink(links, body, network(request, server)),
    )
    .post('/auth/password-link/consume', async ({ request, body, set, server }) => {
      await consumeLink(links, body, {
        network: network(request, server),
        signal: request.signal,
      });
      set.status = 204;
      return '';
    });
};
