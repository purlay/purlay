/**
 * The three moments (`ui/moment.ts`, D-468) in a real browser, each where it plays: signing in by a password, a code and a link;
 * a Yap decided; work made done in the List, on a grouped List, on the Board and in the panel. Each is drawn once, over a change
 * already made, and is gone; a press ends it and acts on the page; under reduced motion none is drawn and each change is made.
 *
 * Whether one was drawn is seen as its layer is added, with the marks it put on the page, never sampled, so no test races one.
 * The sign-in's own answers are told here (the seeded people have no password); the session and all that follows are real.
 */
import type { Page } from '@playwright/test';
import { messageId, type Idea, type IdeaDetailAnswer, type WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const METHODS = {
  github: false,
  email: true,
  oidc: null,
  google: false,
  signUp: 'open',
  password: true,
  passwordReset: true,
};
const SESSION_COOKIE = '__Host-purlay_session';
const LAYER = '.moment-layer';
const FRAME = '[data-shell="frame"]';

/** The marks each moment drawn put on the page (`data-moment`), in the order they played; a moment with none is `[]`. */
const drawnMoments = (page: Page): Promise<readonly (readonly string[])[]> =>
  page.evaluate(() => Reflect.get(window, '__moments') as string[][]);
/** The words of each part of the page a moment moved a copy of (`data-stand-in`). */
const standIns = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => Reflect.get(window, '__standIns') as string[]);

const watchMoments = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const drawn: string[][] = [];
    const moved: string[] = [];
    Reflect.set(window, '__moments', drawn);
    Reflect.set(window, '__standIns', moved);
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const added of change.addedNodes)
          if (added instanceof Element && added.classList.contains('moment-layer')) {
            drawn.push(
              [...document.querySelectorAll('[data-moment]')]
                .map((marked) => marked.getAttribute('data-moment') ?? '')
                .toSorted(),
            );
            for (const copy of added.querySelectorAll('[data-stand-in]'))
              moved.push(copy.textContent);
          }
    }).observe(document, { childList: true, subtree: true });
  });
};

const withMotion = async (page: Page): Promise<void> => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await watchMoments(page);
};

/** The moment has played: it was drawn once, with these marks, and nothing of it is left. */
const playedOnce = async (page: Page, marks: readonly string[]): Promise<void> => {
  await expect.poll(() => drawnMoments(page)).toEqual([marks]);
  await expect(page.locator(LAYER)).toHaveCount(0);
  await expect(page.locator('[data-moment]')).toHaveCount(0);
};

// Signing in ------------------------------------------------------------------------------------

type WayIn = (page: Page, open: () => Promise<void>) => Promise<void>;

const bySecret =
  (code: boolean): WayIn =>
  async (page, open) => {
    await page.route('**/api/auth/methods', (route) => route.fulfill({ json: METHODS }));
    await page.route('**/auth/sign-in/email', async (route) => {
      if (!code) await open();
      await route.fulfill({
        json: code ? { twoFactorRedirect: true, twoFactorMethods: ['totp'] } : {},
      });
    });
    await page.route('**/auth/two-factor/verify-totp', async (route) => {
      await open();
      await route.fulfill({ json: {} });
    });
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('dogancan@example.test');
    await page.getByLabel('Password', { exact: true }).fill('not a real password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (code) await page.getByRole('textbox', { name: 'Code' }).fill('123456');
  };

const byLink: WayIn = async (page, open) => {
  await page.route('**/auth/email/preview', (route) =>
    route.fulfill({ json: { email: 'dogancan@example.test' } }),
  );
  await page.route('**/auth/email/consume', async (route) => {
    await open();
    await route.fulfill({ status: 204 });
  });
  await page.goto(`/sign-in/email#${'a'.repeat(64)}`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

const WAYS_IN: readonly (readonly [string, WayIn])[] = [
  ['a password', bySecret(false)],
  ['a password and a code', bySecret(true)],
  ['a link from the mail', byLink],
];

test.describe('signing in', () => {
  /** The server's yes: the browser holds a real session from the answer on. */
  const sessionOf =
    (page: Page, baseURL: string | undefined, token: string) => async (): Promise<void> => {
      await page.context().addCookies([
        {
          name: SESSION_COOKIE,
          value: token,
          domain: new URL(baseURL ?? '').hostname,
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
        },
      ]);
    };

  for (const [way, enter] of WAYS_IN) {
    test(`by ${way} opens the workspace under the moment`, async ({ page, baseURL, world }) => {
      await withMotion(page);
      await enter(page, sessionOf(page, baseURL, world.personas.dogancan.token));
      await playedOnce(page, []);
      await expect(page.locator(FRAME)).toBeVisible();
    });

    test(`by ${way} under reduced motion simply opens it`, async ({ page, baseURL, world }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await watchMoments(page);
      await enter(page, sessionOf(page, baseURL, world.personas.dogancan.token));
      await expect(page.locator(FRAME)).toBeVisible();
      expect(await drawnMoments(page)).toEqual([]);
    });
  }
});

// A Yap -----------------------------------------------------------------------------------------

const toDecision = async (page: Page, slug: string, idea: Idea): Promise<void> => {
  await page.goto(`/w/${slug}/projects/ideas`);
  await page.locator('[data-idea-row]', { hasText: idea.title }).click();
  const panel = page.locator('[data-idea-panel]');
  await panel.getByRole('button', { name: 'Do', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Reason' }).fill('Müşteriler her hafta soruyor.');
};

const anIdea = (api: ApiClient, workspaceId: string): Promise<Idea> =>
  api.post<Idea>(`/api/workspaces/${workspaceId}/ideas`, {
    id: messageId(wallClock()),
    title: uniqueName('Şablon olarak kaydet'),
    detail: { kind: 'idea' },
    source: 'web',
  });

for (const reduced of [false, true])
  test(`a Yap ${reduced ? 'under reduced motion is taken with nothing drawn' : 'closes its window into a tick'}`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await watchMoments(page);
    await signIn('dogancan');
    const idea = await anIdea(api('dogancan'), tenant.workspaceId);
    await toDecision(page, tenant.slug, idea);
    const panel = page.locator('[data-idea-panel]');
    await panel.getByRole('button', { name: 'Save decision' }).click();
    // The whole window closes, as the decision takes it out of Awaiting: not the form alone. It closes on
    // the server's answer; the button alone is no sign of one, being renamed while the save is on its way.
    await expect(panel).toHaveCount(0);
    if (reduced) {
      expect(await drawnMoments(page)).toEqual([]);
    } else {
      await playedOnce(page, []);
      expect(await standIns(page)).toEqual([expect.stringContaining(idea.title)]);
    }
    const { idea: now } = await api('dogancan').get<IdeaDetailAnswer>(
      `/api/workspaces/${tenant.workspaceId}/ideas/${idea.id}`,
    );
    expect(now.state).toMatchObject({ status: 'decided', decision: { value: 'do' } });
  });

// Work made done --------------------------------------------------------------------------------

interface DoneWorld {
  readonly made: MadeProject;
  readonly name: string;
  readonly item: WorkItem;
  /** The done status's name, and the number key that sets it. */
  readonly done: string;
  readonly key: string;
}

const aDoneWorld = async (
  api: ApiClient,
  tenant: { readonly workspaceId: string; readonly slug: string },
): Promise<DoneWorld> => {
  const name = uniqueName('Depo taşıma');
  const made = await makeProject(api, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  const at = made.detail.statuses.findIndex((status) => status.glyph === 'check');
  const item = await addItem(api, tenant.workspaceId, made.detail.id, 'Raf montajı');
  await addItem(api, tenant.workspaceId, made.detail.id, 'Zemin etüdü');
  return {
    made,
    name,
    item,
    done: made.detail.statuses[at]?.name ?? '',
    key: String(at + 1),
  };
};

const PLACES = [
  { where: 'in the List', query: '?cols=status', marks: ['disc', 'done'] },
  {
    where: 'in a List grouped by status, whose row goes to another group',
    query: '?group=status&cols=status',
    marks: ['disc', 'done'],
  },
  { where: 'on the Board', query: '?view=board', marks: ['card-tick', 'disc', 'done'] },
] as const;

test.describe('work made done', () => {
  for (const { where, query, marks } of PLACES)
    test(`${where} is marked where it is, once`, async ({ page, signIn, api, tenant }) => {
      await withMotion(page);
      await signIn('dogancan');
      const { made, name, item, key } = await aDoneWorld(api('dogancan'), tenant);
      await page.goto(`${made.path}${query}`);
      await projectReady(page, name);
      await page.locator(`[data-item-id="${item.id}"]`).focus();
      await page.keyboard.press(key);
      await playedOnce(page, marks);
      // The mark is drawn at the press, ahead of the server's answer.
      const stateNow = async (): Promise<WorkItem['state']> => {
        const now = await api('dogancan').get<WorkItem>(
          `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`,
        );
        return now.state;
      };
      await expect.poll(stateNow).toBe('done');
    });

  test('in the panel is marked on its pill alone', async ({ page, signIn, api, tenant }) => {
    await withMotion(page);
    await signIn('dogancan');
    const { made, item, done } = await aDoneWorld(api('dogancan'), tenant);
    await page.goto(`${made.path}?item=${item.id}`);
    const pill = page.getByRole('complementary').locator('[data-status-pill]');
    await pill.click();
    await page.getByRole('menuitemradio', { name: done }).click();
    await playedOnce(page, ['disc']);
    await expect(pill).toHaveAttribute('data-status-pill', 'check');
  });

  test('a press while it plays ends it and acts on the page', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await withMotion(page);
    // Long enough for the press to come while it plays, however slow the machine.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.setProperty('--duration-moment-done', '60s');
      });
    });
    await signIn('dogancan');
    const { made, name, item, key } = await aDoneWorld(api('dogancan'), tenant);
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const card = page.locator(`[data-item-id="${item.id}"]`);
    await card.focus();
    await page.keyboard.press(key);
    await expect(page.locator(LAYER)).toHaveCount(1);
    await card.click();
    await playedOnce(page, ['card-tick', 'disc', 'done']);
    await expect(page).toHaveURL(new RegExp(`item=${item.id}`));
  });

  test('that the server refuses ends with the card going back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await withMotion(page);
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.setProperty('--duration-moment-done', '60s');
      });
    });
    await signIn('dogancan');
    const { made, name, item, key } = await aDoneWorld(api('dogancan'), tenant);
    let refuse: () => void = () => undefined;
    const asked = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    await page.route(`**/work-items/${item.id}`, async (route) => {
      if (route.request().method() !== 'PATCH') {
        await route.fallback();
        return;
      }
      await asked;
      await route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: 'refused' } });
    });
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    await page.locator(`[data-item-id="${item.id}"]`).focus();
    await page.keyboard.press(key);
    await expect(page.locator(LAYER)).toHaveCount(1);
    refuse();
    await playedOnce(page, ['card-tick', 'disc', 'done']);
  });

  test('under reduced motion is made with nothing drawn', async ({ page, signIn, api, tenant }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchMoments(page);
    await signIn('dogancan');
    const { made, name, item, key } = await aDoneWorld(api('dogancan'), tenant);
    await page.goto(`${made.path}?cols=status`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${item.id}"]`);
    await row.focus();
    await page.keyboard.press(key);
    await expect(row.locator('[data-status-pill="check"]')).toBeVisible();
    expect(await drawnMoments(page)).toEqual([]);
  });
});
