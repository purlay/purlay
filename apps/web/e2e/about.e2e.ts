/**
 * About, and the window of release notes (D-248), against the real API and the real build: the version this
 * server runs, the newest release the server learned from its GitHub (the demo's stand-in names one far ahead of
 * any this repository will make), and the notes that open once per version per browser — shown on the first
 * screen, closed, and not shown again by a reload.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { openSettings, RELEASE_NOTES_SEEN_KEY, RUNNING_VERSION } from './support';

/** A confetti run as the page saw it: a runner that looks late cannot time it, nor read it once it is gone (#2542). */
interface ConfettiRun {
  /** The layer each time it went up, as it was then. */
  readonly up: {
    readonly pieces: number;
    /** When the last piece lands, by the animations' own times, from the throw (ms). */
    readonly lastLandsMs: number;
    readonly hidden: string | null;
    readonly pointer: string;
    readonly layer: number;
    /** The window's own layer; none where no window was up. */
    readonly window: number | null;
  }[];
  /** How many pieces had landed when it was removed, each time. */
  readonly gone: number[];
}

declare global {
  interface Window {
    confettiRun?: ConfettiRun;
  }
}

/** Run in the page before its own scripts: notes the confetti's layer coming and going, and its pieces landing. */
const watchConfetti = (): void => {
  const run: ConfettiRun = { up: [], gone: [] };
  window.confettiRun = run;
  let shown = false;
  let landed = 0;
  // Heard on the way down, so before the product's own listener takes the layer away on the last one.
  document.addEventListener(
    'animationend',
    (event) => {
      const piece = event.target as Element;
      if (piece.parentElement?.getAttribute('data-testid') === 'confetti') landed += 1;
    },
    true,
  );
  new MutationObserver(() => {
    const show = document.querySelector('[data-testid="confetti"]');
    if ((show !== null) === shown) return;
    shown = show !== null;
    if (show === null) {
      run.gone.push(landed);
      return;
    }
    const dialog = document.querySelector('[role="dialog"]');
    const style = getComputedStyle(show);
    const ends = show
      .getAnimations({ subtree: true })
      .map((each) => Number(each.effect?.getComputedTiming().endTime));
    run.up.push({
      pieces: show.childElementCount,
      lastLandsMs: Math.max(...ends),
      hidden: show.getAttribute('aria-hidden'),
      pointer: style.pointerEvents,
      layer: Number(style.zIndex),
      window: dialog === null ? null : Number(getComputedStyle(dialog).zIndex),
    });
  }).observe(document, { childList: true, subtree: true });
};

test.describe('About', () => {
  test('names the version the server runs and the newest release, and says one is newer @look', async ({
    page,
    signIn,
    tenant,
    expectNoAxe,
  }) => {
    await signIn();
    const main = await openSettings(page, tenant.slug, 'about', 'About');
    const versions = main.getByRole('region', { name: 'Version' });
    await expect(versions.getByText(RUNNING_VERSION, { exact: true })).toBeVisible();
    await expect(versions.getByText('99.0.0', { exact: true })).toBeVisible();
    await expect(versions.getByText('Published Nov 1, 2026')).toBeVisible();
    await expect(versions.getByRole('status')).toHaveText('Version 99.0.0 is available.');
    await expect(versions.getByRole('link', { name: /View release on GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/purlay/purlay/releases/tag/v99.0.0',
    );
    const source = main.getByRole('region', { name: 'Open source' });
    await expect(source.getByText('AGPL-3.0-or-later')).toBeVisible();
    await expect(source.getByRole('link', { name: 'github.com/purlay/purlay' })).toHaveAttribute(
      'href',
      'https://github.com/purlay/purlay',
    );
    await expectNoAxe();
  });

  test('What’s new opens the notes of the running version, which a keyboard closes', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    const main = await openSettings(page, tenant.slug, 'about', 'About');
    await main.getByRole('button', { name: 'What’s new' }).click();
    const dialog = page.getByRole('dialog', { name: `What’s new in Purlay ${RUNNING_VERSION}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 3 }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test.describe('the release notes after an update', () => {
  test('open once on the first screen, and a reload does not open them again @look', async ({
    page,
    signIn,
    tenant,
    expectNoAxe,
  }) => {
    // The window has nothing to show without the file this version was cut with: say so, rather than time out
    // waiting for a dialog that cannot come. (`scripts/changelog.test.ts` holds that the file exists.)
    const notes = join(import.meta.dirname, `../../../docs/changelog/v${RUNNING_VERSION}.md`);
    expect(existsSync(notes), `${notes} is missing, so there are no release notes to open`).toBe(
      true,
    );
    // This browser has not seen them. The fixture's context script (`skipReleaseNotes`) marks the version seen
    // on every page load that finds no mark, and a page script runs after a context script: so this one, which
    // removes the mark, runs second and wins — and only once per tab, because on the reload below the mark closing
    // stored must stay, and the fixture's script would otherwise find it removed and put it back.
    await page.addInitScript((key) => {
      if (window.sessionStorage.getItem('about-spec-forgot') === null) {
        window.sessionStorage.setItem('about-spec-forgot', '1');
        window.localStorage.removeItem(key);
      }
    }, RELEASE_NOTES_SEEN_KEY);
    await signIn();
    await page.goto(`/w/${tenant.slug}`);
    const dialog = page.getByRole('dialog', { name: `What’s new in Purlay ${RUNNING_VERSION}` });
    await expect(dialog).toBeVisible();
    // Every category has a quiet heading. The suite runs with reduced motion, and a person who
    // asked for less gets no confetti (D-261): the window is the whole of the greeting.
    await expect(dialog.getByRole('heading', { level: 3 }).first()).toBeVisible();
    await expect(page.getByTestId('confetti')).toHaveCount(0);
    await expectNoAxe(dialog);

    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toBeHidden();
    await expectNoAxe();
    expect(
      await page.evaluate((key) => window.localStorage.getItem(key), RELEASE_NOTES_SEEN_KEY),
    ).toBe(RUNNING_VERSION);

    await page.reload();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(dialog).toBeHidden();
  });
});

test.describe('the release notes with motion allowed (D-261)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('confetti goes up over the window, for the eye only, and the page is as clean as without them @look', async ({
    page,
    signIn,
    tenant,
    expectNoAxe,
  }) => {
    await page.addInitScript((key) => {
      if (window.sessionStorage.getItem('about-spec-forgot') === null) {
        window.sessionStorage.setItem('about-spec-forgot', '1');
        window.localStorage.removeItem(key);
      }
    }, RELEASE_NOTES_SEEN_KEY);
    await page.addInitScript(watchConfetti);
    await signIn();
    await page.goto(`/w/${tenant.slug}`);
    const dialog = page.getByRole('dialog', { name: `What’s new in Purlay ${RUNNING_VERSION}` });
    await expect(dialog).toBeVisible();
    // axe reads what is painted: a piece over text is a contrast it measures, and it moves. The show is
    // hidden from assistive technology, so the contract is that the page is clean once it is over — the run ends
    // by itself, and the layer removes itself — with the window still open under it.
    await expect
      .poll(() => page.evaluate(() => window.confettiRun?.gone.length), { timeout: 10_000 })
      .toBe(1);
    await expect(page.getByTestId('confetti')).toHaveCount(0);
    const run = await page.evaluate(() => window.confettiRun);
    // One run of a few seconds, then gone — not a chain, not a loop.
    expect(run?.up).toHaveLength(1);
    const [up, gone] = [run?.up[0], run?.gone[0]];
    if (up === undefined || gone === undefined) throw new Error('the confetti was not seen');
    expect(up.lastLandsMs).toBeGreaterThan(2_500);
    expect(up.lastLandsMs).toBeLessThan(7_000);
    // It stays until the last piece has landed.
    expect(up.pieces).toBeGreaterThan(0);
    expect(gone).toBe(up.pieces);
    // Hidden from a screen reader and out of the pointer's way: a flourish, never information, never in the way.
    expect(up.hidden).toBe('true');
    expect(up.pointer).toBe('none');
    // Over the window, not behind it: its layer is above the dialog's.
    if (up.window === null) throw new Error('the confetti went up with no window under it');
    expect(up.layer).toBeGreaterThan(Number.isNaN(up.window) ? 0 : up.window);
    await expect(dialog).toBeVisible();
    // The window and what greets it are the subject here; the feed behind a modal is audited by its own tests.
    await expectNoAxe(dialog);
    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toBeHidden();
  });
});
