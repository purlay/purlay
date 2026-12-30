/**
 * The sign-in card as a browser lays it out (`UX.md` §9, §11): its top never moves whatever a step or an answer takes, less
 * motion asked for leaves opacity alone, what is typed while it arrives is kept, a finger finds every target, and no state of it
 * is one the accessibility audit objects to. The server's answers are told here; a real password and a real code are
 * `two-factor.e2e.ts`'s.
 */
import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { STILL } from '../screenshot-tolerance';

const METHODS = {
  github: true,
  email: true,
  oidc: { name: 'Acme SSO' },
  google: true,
  signUp: 'open',
  password: true,
  passwordReset: true,
};

type Answer = (route: Route) => Promise<void>;

const refused =
  (status: number, code: string): Answer =>
  (route) =>
    route.fulfill({ status, json: { code, message: code } });
const asksForTheCode: Answer = (route) =>
  route.fulfill({ json: { twoFactorRedirect: true, twoFactorMethods: ['totp'] } });

const arrive = async (page: Page, answer: Answer = asksForTheCode): Promise<void> => {
  await page.route('**/api/auth/methods', (route) => route.fulfill({ json: METHODS }));
  await page.route('**/auth/sign-in/email', answer);
  await page.goto('/sign-in');
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toBeVisible();
};

const send = async (page: Page): Promise<void> => {
  await page.getByLabel('Email address').fill('ayse@example.test');
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

const topOf = (page: Page): Promise<number> =>
  page.locator('.sign-in-card').evaluate((card) => card.getBoundingClientRect().top);

test.describe('the sign-in card', () => {
  test('keeps its top and its title where they are through an answer and a change of step', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let answer = refused(401, 'INVALID_EMAIL_OR_PASSWORD');
    await arrive(page, (route) => answer(route));
    const title = page.getByRole('heading', { level: 1, name: 'Sign in to Purlay' });
    const before = { top: await topOf(page), title: await title.boundingBox() };

    await send(page);
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
    expect({ top: await topOf(page), title: await title.boundingBox() }).toEqual(before);

    answer = asksForTheCode;
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Code' })).toBeFocused();
    expect(await topOf(page)).toBe(before.top);

    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
    expect({ top: await topOf(page), title: await title.boundingBox() }).toEqual(before);
  });

  test('where less motion is asked for, nothing but opacity changes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const moved = new Set<string>();
      Object.assign(window, { moved });
      const look = (): void => {
        for (const animation of document.getAnimations()) {
          const { effect } = animation;
          if (!(effect instanceof KeyframeEffect)) continue;
          for (const frame of effect.getKeyframes()) {
            for (const property of Object.keys(frame)) moved.add(property);
          }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await arrive(page);
    await send(page);
    await expect(page.getByRole('textbox', { name: 'Code' })).toBeFocused();
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.locator('[data-step]')).toHaveCount(1);
    const moved = await page.evaluate(() => [
      ...(window as unknown as { moved: ReadonlySet<string> }).moved,
    ]);
    expect(moved).toContain('opacity');
    const ofAFrame = ['offset', 'computedOffset', 'easing', 'composite'];
    expect(moved.filter((property) => !ofAFrame.includes(property))).toEqual(['opacity']);
  });

  test('what is typed while it arrives is in the address', async ({ page }) => {
    await page.route('**/api/auth/methods', (route) => route.fulfill({ json: METHODS }));
    await page.goto('/sign-in', { waitUntil: 'commit' });
    const address = page.getByLabel('Email address');
    await expect(address).toBeFocused();
    await page.keyboard.type('ayse@example.test');
    await expect(address).toHaveValue('ayse@example.test');
    await expect(address).toHaveAttribute('name', 'email');
    await expect(address).toHaveAttribute('autocomplete', 'username');
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toHaveAttribute('name', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'current-password');
  });

  // Too many attempts is the component test's: a 429 in a page of this suite is read as a spent write budget (`fixtures.ts`).
  for (const [state, answer, shown] of [
    ['a wrong password', refused(401, 'INVALID_EMAIL_OR_PASSWORD'), /not right|wrong/i],
    ['the second step', asksForTheCode, /6-digit/],
  ] as const) {
    test(`${state} has nothing the accessibility audit objects to @look`, async ({
      page,
      expectNoAxe,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await arrive(page, answer);
      await send(page);
      await expect(page.locator('.sign-in-card').getByText(shown).first()).toBeVisible();
      await expectNoAxe();
    });
  }

  for (const theme of [null, 'midnight'] as const) {
    test(`looks the same as it did, ${theme ?? 'in the project’s theme'} @look`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (theme !== null) {
        await page.addInitScript((chosen) => {
          window.localStorage.setItem('purlay.theme', chosen);
        }, theme);
      }
      const name = theme === null ? '' : `-${theme}`;
      let answer = refused(401, 'INVALID_EMAIL_OR_PASSWORD');
      await arrive(page, (route) => answer(route));
      await send(page);
      await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
      // Soft: a difference fails the test all the same, and the pictures after it are still taken and compared.
      await expect.soft(page).toHaveScreenshot(`sign-in-wrong${name}.png`, STILL);
      answer = asksForTheCode;
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.locator('[data-step]')).toHaveCount(1);
      await expect(page.getByRole('textbox', { name: 'Code' })).toBeFocused();
      await expect.soft(page).toHaveScreenshot(`sign-in-code${name}.png`, STILL);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page).toHaveScreenshot(`sign-in-code-phone${name}.png`, STILL);
    });
  }

  test.describe('under a finger', () => {
    test.use({ hasTouch: true, isMobile: true });
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      test(`every target is 44px, ${String(viewport.width)}x${String(viewport.height)}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await arrive(page);
        // A target is as tall as the band of its middle a press finds it in: what a finger meets, padding or a layer included.
        const small = (): Promise<string[]> =>
          page.locator('.sign-in-card :is(a, button, input, summary)').evaluateAll((targets) =>
            targets
              .filter((target) => target.checkVisibility() && target.closest('[inert]') === null)
              .map((target) => {
                // A press reaches only what is on the screen: each is looked at where a scroll brings it.
                target.scrollIntoView({ block: 'center' });
                const box = target.getBoundingClientRect();
                let rows = 0;
                for (let y = Math.floor(box.top) - 40; y < box.bottom + 40; y++) {
                  const found = document.elementFromPoint(box.left + box.width / 2, y + 0.5);
                  if (found !== null && target.contains(found)) rows++;
                }
                return { target, width: box.width, rows };
              })
              .filter(({ width, rows }) => width < 44 || rows < 44)
              .map(({ target, rows }) => `${target.outerHTML.slice(0, 80)} ${String(rows)}`),
          );
        expect(await small()).toEqual([]);
        await send(page);
        await expect(page.getByRole('textbox', { name: 'Code' })).toBeVisible();
        await expect(page.locator('[data-step]')).toHaveCount(1);
        expect(await small()).toEqual([]);
      });
    }
  });

  test('on sign-up, the link back to Sign in takes a finger and moves nothing', async ({
    page,
  }) => {
    await page.route('**/api/auth/methods', (route) => route.fulfill({ json: METHODS }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/sign-up');
    const link = page.getByRole('link', { name: 'Sign in', exact: true });
    await expect(link).toBeVisible();
    // The band of its middle a press finds it in, and the line it stands in, which is no taller for it.
    const { rows, line } = await link.evaluate((target) => {
      target.scrollIntoView({ block: 'center' });
      const box = target.getBoundingClientRect();
      let found = 0;
      for (let y = Math.floor(box.top) - 40; y < box.bottom + 40; y++) {
        const at = document.elementFromPoint(box.left + box.width / 2, y + 0.5);
        if (at !== null && target.contains(at)) found++;
      }
      return { rows: found, line: target.parentElement?.getBoundingClientRect().height ?? 0 };
    });
    expect(rows).toBeGreaterThanOrEqual(44);
    expect(line).toBeLessThan(24);
  });

  test('the other ways in are read at the size of Sign in @look', async ({ page }) => {
    await arrive(page);
    const size = (target: Locator): Promise<string> =>
      target.evaluate((element) => getComputedStyle(element).fontSize);
    const signIn = await size(page.getByRole('button', { name: 'Sign in', exact: true }));
    for (const name of ['Continue with Acme SSO', 'Continue with GitHub', 'Continue with Google'])
      expect(await size(page.getByRole('link', { name }))).toBe(signIn);
  });

  test('in a contrast theme, Sign in reads as unavailable while it is asked @look', async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    // Never answered: the button stays busy, and refuses a press, for as long as it is looked at.
    await arrive(page, () => new Promise<void>(() => undefined));
    await send(page);
    const button = page.getByRole('button', { name: 'Signing in' });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    const unavailable = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'GrayText';
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    await expect(button).toHaveCSS('color', unavailable);
  });

  /** How tall a band a press finds a target in: the rows along its middle, from well above it to well below, that reach it. */
  const pressable = (page: Page, name: string): Promise<number> =>
    page.getByRole('link', { name }).evaluate((target) => {
      const box = target.getBoundingClientRect();
      let rows = 0;
      for (let y = Math.floor(box.top) - 40; y < box.bottom + 40; y++) {
        const found = document.elementFromPoint(box.left + box.width / 2, y + 0.5);
        if (found !== null && target.contains(found)) rows++;
      }
      return rows;
    });

  test('Forgot your password? is found over its whole height, never under the password field', async ({
    page,
  }) => {
    await arrive(page);
    expect(await pressable(page, 'Forgot your password?')).toBeGreaterThanOrEqual(32);
  });

  test.describe('Forgot your password? under a finger', () => {
    test.use({ hasTouch: true, isMobile: true });
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      test(`is a finger's height, ${String(viewport.width)}x${String(viewport.height)}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await arrive(page);
        expect(await pressable(page, 'Forgot your password?')).toBeGreaterThanOrEqual(44);
      });
    }
  });
});
