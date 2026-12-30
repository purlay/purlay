/**
 * The signed-in person's own: their account, sessions, exports, profile, quiet hours, away, locale and the devices that
 * are told of what needs them, and the release this server runs.
 */
import type { pushConfiguration } from '../../../modules/push/settings';
import { askForMyExport, downloadMyExport, readMyExports } from '../exports';
import { readLatestRelease } from '../releases';
import {
  readMySignIn,
  eraseMyAccount,
  removeMyIdentity,
  askFirstPasswordLetter,
  setMyFirstPassword,
  type EraseDependencies,
} from '../auth';
import { clientAddress, peerOf } from '../client-address';
import { endMySession, readMySessions } from '../devices';
import { dismissMyPasswordLinkNotice } from '../password-link-notice';
import { readMe } from '../workspaces';
import {
  readPushKey,
  setMyLocale,
  subscribeApnsDevice,
  subscribeDevice,
  unsubscribeApnsDevice,
  unsubscribeDevice,
} from '../push';
import { updateMyProfile } from '../profile';
import { readMyQuietHours, setMyQuietHours } from '../quiet-hours';
import { setMyAway } from '../away';
import { Elysia, type AnyElysia } from 'elysia';
import { creatingOf, sendingOf, type RouteContext } from '../route-context';
import { respond } from '../route-answers';

export const meRoutes = (
  context: RouteContext,
  own: {
    readonly browserPush: ReturnType<typeof pushConfiguration>;
    readonly apnsScope: string | undefined;
    readonly releases: Parameters<typeof readLatestRelease>[0]['releases'];
    readonly erasureServices: EraseDependencies['erasureServices'];
  },
): AnyElysia => {
  const { dependencies, sockets } = context;
  const { releases, erasureServices } = own;
  const creating = creatingOf(context);
  const sending = sendingOf(context);
  const pushDependencies = { ...dependencies, pushConfiguration: own.browserPush };
  const apnsDependencies = { ...dependencies, apnsScope: own.apnsScope };
  const serveMyExport = async ({
    request,
    params,
  }: {
    request: Request;
    params: { exportId: string };
  }): Promise<Response> => {
    const { body, headers } = await downloadMyExport(
      { ...dependencies, personalCatalogue: context.modules.personalExportCatalogue },
      request,
      params.exportId,
    );
    // A cancel must reach the archive's stream so the spent archive is removed.
    return new Response(body, { headers });
  };

  return (
    new Elysia()
      .post('/api/me/erase', async ({ request, body, set }) =>
        respond(
          set,
          await eraseMyAccount(
            {
              ...dependencies,
              bus: sockets.bus,
              erasureServices,
            },
            request,
            body,
          ),
        ),
      )
      .post('/api/me/exports', async ({ request, set }) => {
        const asked = await askForMyExport(dependencies, request);
        set.status = 202;
        return asked;
      })
      .get('/api/me/exports', async ({ request }) => await readMyExports(dependencies, request))
      .get('/api/me/exports/:exportId/download', serveMyExport)
      .post('/api/me/exports/:exportId/download', serveMyExport)
      .get('/api/me', async ({ request }) => await readMe(creating, request))
      .get(
        '/api/releases/latest',
        async ({ request }) =>
          await readLatestRelease({ auth: dependencies.auth, releases }, request),
      )
      .get('/api/me/sign-in', async ({ request }) => await readMySignIn(dependencies, request))
      .post('/api/me/sign-in/remove', async ({ request, server, body, set }) => {
        await removeMyIdentity(
          { ...dependencies, bus: sockets.bus },
          request,
          body,
          clientAddress(peerOf(server, request), request.headers, dependencies.config.TRUST_PROXY),
        );
        set.status = 204;
        return null;
      })
      .post('/api/me/password', async ({ request, body, set }) => {
        await setMyFirstPassword(dependencies, request, body);
        set.status = 204;
        return null;
      })
      .post('/api/me/password/letter', async ({ request, set }) => {
        await askFirstPasswordLetter(dependencies, request);
        set.status = 204;
        return null;
      })
      .post('/api/me/password-link/seen', async ({ request, body, set }) => {
        await dismissMyPasswordLinkNotice(dependencies, request, body);
        set.status = 204;
        return null;
      })
      .get(
        '/api/me/sessions',
        async ({ request }) => await readMySessions({ ...dependencies, bus: sockets.bus }, request),
      )
      .delete('/api/me/sessions/:sessionId', async ({ request, params, set }) => {
        await endMySession({ ...dependencies, bus: sockets.bus }, request, params.sessionId);
        set.status = 204;
        return null;
      })
      .patch(
        '/api/me/profile',
        async ({ request, body }) => await updateMyProfile(sending, request, body),
      )
      .get(
        '/api/me/quiet-hours',
        async ({ request }) => await readMyQuietHours(dependencies, request),
      )
      .put(
        '/api/me/quiet-hours',
        async ({ request, body }) => await setMyQuietHours(dependencies, request, body),
      )
      // Away by choice (D-257): stored, then told again through the presence this node keeps.
      .put(
        '/api/me/away',
        async ({ request, body }) => await setMyAway(dependencies, sockets.online, request, body),
      )
      .put('/api/me/locale', async ({ request, body, set }) => {
        await setMyLocale(pushDependencies, request, body);
        set.status = 204;
        return null;
      })
      .get('/api/push/key', async ({ request }) => await readPushKey(pushDependencies, request))
      .post('/api/push/subscriptions', async ({ request, body, set }) => {
        await subscribeDevice(pushDependencies, request, body);
        set.status = 204;
        return null;
      })
      .post('/api/push/subscriptions/remove', async ({ request, body, set }) => {
        await unsubscribeDevice(pushDependencies, request, body);
        set.status = 204;
        return null;
      })
      .post('/api/push/apns/subscriptions', async ({ request, body, set }) => {
        await subscribeApnsDevice(apnsDependencies, request, body);
        set.status = 204;
        return null;
      })
      .post('/api/push/apns/subscriptions/remove', async ({ request, body, set }) => {
        await unsubscribeApnsDevice(dependencies, request, body);
        set.status = 204;
        return null;
      })
  );
};
