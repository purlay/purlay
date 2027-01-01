/** The caller's own passkeys (#2517, D-566). */
import { Elysia, type AnyElysia } from 'elysia';
import { networkOf } from '../client-address';
import { addMyPasskey, askMyPasskeyOptions } from '../passkeys';
import type { RouteContext } from '../route-context';

export const passkeyRoutes = ({ dependencies }: RouteContext): AnyElysia =>
  new Elysia()
    .post(
      '/api/me/passkeys/options',
      async ({ request, server, body }) =>
        await askMyPasskeyOptions(
          dependencies,
          request,
          body,
          networkOf(request, server, dependencies.config.TRUST_PROXY),
        ),
    )
    .post('/api/me/passkeys', async ({ request, body, set }) => {
      const added = await addMyPasskey(dependencies, request, body);
      set.status = 201;
      return added;
    });
