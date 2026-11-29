/**
 * The preview's people: the demo's viewer `dogancan`, whom the demo seed already made, and eleven more with Turkish and English
 * names. Written directly, as the demo seed writes its people: there is no route that makes an account (sign-in is a provider's,
 * and an invitation needs a mailbox the preview does not have).
 */
import type { PreviewContext, PreviewSeeder } from './context';

export const VIEWER = 'dogancan';

/** Who is in the preview, by the username a browser signs in with (`/__demo/login?as=<username>`). */
const PREVIEW_PEOPLE = {
  ayse: 'Ayşe Yılmaz',
  ilker: 'İlker Öztürk',
  cagla: 'Çağla Şahin',
  gokhan: 'Gökhan Ünal',
  isil: 'Işıl Doğan',
  sule: 'Şule Güneş',
  emma: 'Emma Clarke',
  oliver: 'Oliver Bennett',
  umit: 'Ümit Çelik',
  burak: 'Burak Kılıç',
  nora: 'Nora Fischer',
} as const;
export type PreviewUsername = keyof typeof PREVIEW_PEOPLE | typeof VIEWER;

/** Who leaves Önizleme Atölyesi after items were assigned to them (D-355), and whose account is erased (D-256). */
export const DEPARTING = 'burak';
export const ERASED = 'nora';

const viewer = async (context: PreviewContext): Promise<void> => {
  const user = await context.database
    .selectFrom('users')
    .select(['id', 'display_name'])
    .where('username', '=', VIEWER)
    .executeTakeFirst();
  if (user === undefined) {
    throw new Error(
      `the preview is seeded after the demo seed, which makes ${VIEWER}; nobody of that name is here`,
    );
  }
  context.people.set(VIEWER, {
    userId: user.id,
    username: VIEWER,
    displayName: user.display_name,
    cookie: await context.freshCookie(user.id),
  });
};

export const seedPeople: PreviewSeeder = async (context) => {
  await viewer(context);
  for (const [username, displayName] of Object.entries(PREVIEW_PEOPLE)) {
    const user = await context.database
      .insertInto('users')
      .values({ email: `${username}@onizleme.example`, username, display_name: displayName })
      .returning('id')
      .executeTakeFirstOrThrow();
    context.people.set(username, {
      userId: user.id,
      username,
      displayName,
      cookie: await context.freshCookie(user.id),
    });
  }
};
