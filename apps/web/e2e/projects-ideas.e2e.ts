/**
 * Fikirler through the real server (D-450, D-451, D-452): an owner captures an idea with C and its dialog, scores and decides
 * from the keyboard with a reason, sends one to Sonra and finds it under Decisions with the day it comes back, and the focus is
 * never left on the page's body; a member captures on a phone's sheet and reads an idea's panel with no decision bar; a guest
 * has no such place. Every screen is held to axe. Light and dark, by the run's projects; the narrow window is the phone's 390.
 *
 * Each test is a newcomer in a workspace of their own (`workspaceFor`), so what it photographs and counts is its own.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type Idea } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { makeProject, nameAs, snapshotOf } from './projects-world';
import { STILL } from '../screenshot-tolerance';
import { isNarrow, shellReady, skipReleaseNotes, wallClock } from './support';

/** The phone's window: the sheet, the stacked rows, the panel over the whole screen. */
const PHONE = { width: 390, height: 844 } as const;

interface Place {
  readonly owner: Newcomer;
  readonly member: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
}

/** An owner and a member in a workspace of the owner's, in the tests' zone (UTC). */
const aPlace = async (newcomer: (label: string) => Promise<Newcomer>): Promise<Place> => {
  const owner = await newcomer('ideas-owner');
  const member = await newcomer('ideas-member');
  const workspace = await workspaceFor(owner, member);
  return { owner, member, workspace };
};

const capture = async (
  who: Newcomer,
  workspaceId: string,
  title: string,
  detail: Record<string, unknown> = { kind: 'idea' },
): Promise<Idea> =>
  await who.api.post<Idea>(`/api/workspaces/${workspaceId}/ideas`, {
    id: messageId(wallClock()),
    title,
    detail,
    source: 'web',
  });

const openIdeas = async (page: Page, slug: string, search = ''): Promise<void> => {
  await skipReleaseNotes(page.context());
  await page.goto(`/w/${slug}/projects/ideas${search}`);
  await shellReady(page);
  await expect(
    page.getByRole('main').getByRole('heading', { level: 1, name: 'Ideas' }),
  ).toBeVisible();
};

/** Where the focus is, so a step that moves it can be held to never leaving it on the body. */
const focusIsSomewhere = async (page: Page): Promise<void> => {
  await expect
    .poll(async () => await page.evaluate(() => document.activeElement === document.body))
    .toBe(false);
};

const rowOf = (page: Page, title: string): ReturnType<Page['locator']> =>
  page.locator('[data-idea-row]', { hasText: title });

test.describe('Fikirler', () => {
  test('an owner captures with C, scores with a digit, decides Sonra with a reason and finds it under Decisions @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const first = await capture(member, workspace.id, 'Projeyi şablon olarak kaydet');
    await capture(member, workspace.id, 'Arama Türkçe karakterde sonuç vermiyor', {
      kind: 'bug',
      severity: 'high',
    });
    const page = await owner.page();
    if (isNarrow(page)) await page.setViewportSize(PHONE);
    await openIdeas(page, workspace.slug);
    const main = page.getByRole('main');
    await expect(rowOf(page, first.title)).toBeVisible();
    // The whole page, the owner's: an unscoped audit would read the fixture's own empty page.
    await expectNoAxe(page.locator('html'));

    // C anywhere on the screen: the dialog, its title focused; Enter saves and closes it.
    await page.keyboard.press('c');
    const dialog = page.getByRole('dialog', { name: 'New idea' });
    await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await expectNoAxe(dialog);
    await page.keyboard.type('Görev listesini CSV olarak dışa aktar');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(rowOf(page, 'Görev listesini CSV olarak dışa aktar')).toBeVisible();
    await focusIsSomewhere(page);

    // A digit on a row is a step of its score: unscored, its panel opens with the step chosen.
    await rowOf(page, first.title).focus();
    await page.keyboard.press('3');
    const panel = page.locator('[data-idea-panel]');
    await expect(panel.getByRole('heading', { level: 2, name: first.title })).toBeFocused();
    await expect(
      panel.getByRole('group', { name: 'Impact' }).getByRole('button', { name: 'Large' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expectNoAxe(panel);

    // S: Sonra, the focus in its reason; a Sonra is not saved without one.
    await page.keyboard.press('s');
    const reason = panel.getByRole('textbox', { name: 'Reason' });
    await expect(reason).toBeFocused();
    await panel.getByRole('button', { name: 'Save decision' }).click();
    await expect(
      panel.getByText('Write a reason: it is kept and the author is told'),
    ).toBeVisible();
    await reason.fill('Önce şablon kütüphanesi bitsin.');
    await page.keyboard.press('ControlOrMeta+Enter');
    // Decided from Awaiting, it leaves the tab; the toast says so with its Undo, and the focus goes on, not to the body.
    await expect(page.getByText(/^Decision on F-\d+: Later$/)).toBeVisible();
    await expect(rowOf(page, first.title)).toHaveCount(0);
    await focusIsSomewhere(page);
    const decided = await owner.api.get<{ idea: Idea }>(
      `/api/workspaces/${workspace.id}/ideas/${first.id}`,
    );
    expect(decided.idea.state.status).toBe('decided');

    // Decisions: under Sonra, with the day it comes back.
    await main
      .getByRole('navigation', { name: 'Ideas by decision' })
      .getByRole('link', { name: 'Decisions' })
      .click();
    const later = rowOf(page, first.title);
    await expect(later).toBeVisible();
    await expect(main.getByRole('heading', { level: 2, name: /^Later/ })).toBeVisible();
    await expect(later).toContainText(/Back on/);
    await expectNoAxe(page.locator('html'));

    // Opened again: its record and its reason, Escape gives the focus back to its row.
    await later.click();
    await expect(panel).toContainText('Önce şablon kütüphanesi bitsin.');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(later).toBeFocused();
  });

  test('a member captures on the phone’s sheet and reads an idea with no decision bar @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const idea = await capture(owner, workspace.id, 'Pano sütunlarına iş sınırı koyabilelim');
    const page = await member.page();
    await page.setViewportSize(PHONE);
    await openIdeas(page, workspace.slug);
    await page.getByRole('main').getByRole('button', { name: 'New idea' }).click();
    // Its name follows its kind: New idea, then New bug.
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await sheet.getByRole('button', { name: 'Bug', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'Title' }).fill('Ek yüklerken sayfa donuyor');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet).toBeHidden();
    const listed = await member.api.get<{ data: Idea[] }>(
      `/api/workspaces/${workspace.id}/ideas?view=awaiting`,
    );
    const made = listed.data.find((each) => each.title === 'Ek yüklerken sayfa donuyor');
    expect(made?.detail.kind).toBe('bug');
    expect(made?.origin.source).toBe('phone');

    await rowOf(page, idea.title).click();
    const panel = page.locator('[data-idea-panel]');
    await expect(panel.getByRole('heading', { level: 2, name: idea.title })).toBeFocused();
    await expect(panel.getByText('Owners and admins decide')).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Do/ })).toHaveCount(0);
    // A decision key does nothing for a member.
    await page.keyboard.press('y');
    await expect(panel.getByRole('textbox', { name: 'Reason' })).toHaveCount(0);
    await expectNoAxe(page.locator('html'));
  });

  test('the decision bar fits a phone’s width in each of its states, in English and Turkish, no word broken and nothing past its edge (#2097)', async ({
    newcomer,
    browser,
  }) => {
    test.setTimeout(180_000);
    const { owner, workspace } = await aPlace(newcomer);
    const awaiting = await capture(owner, workspace.id, 'Projeyi şablon olarak kaydet');
    const later = await capture(owner, workspace.id, 'Takvimde haftayı pazartesi başlat');
    await owner.api.post(`/api/workspaces/${workspace.id}/ideas/${later.id}/decision`, {
      value: 'later',
      reason: 'Önce hafta başı ayarı gelsin.',
      revisitIn: '1m',
      basedOn: null,
    });
    const english = await owner.page();
    await openIdeas(english, workspace.slug);
    // The same owner whose browser is Turkish: its words are the longest the bar holds.
    const context = await browser.newContext({
      baseURL: new URL(english.url()).origin,
      reducedMotion: 'reduce',
      locale: 'tr-TR',
      storageState: await english.context().storageState(),
    });
    await skipReleaseNotes(context);
    const turkish = await context.newPage();
    for (const page of [english, turkish]) {
      const panel = page.locator('[data-idea-panel]');
      /**
       * The foot `inBar` is in: every line of a control's words laid on one line, the three choices on one, the foot as wide as
       * its box and the page as wide as the window.
       */
      const expectFits = async (inBar: Locator, state: string): Promise<void> => {
        const broken = await inBar.evaluate((control) => {
          const found: string[] = [];
          // The panel's foot: its child that holds the bar, whatever comes before it.
          const element = control.closest('[data-idea-panel] > *');
          if (element === null) return ['no foot'];
          if (element.scrollWidth > element.clientWidth) found.push('the foot overflows');
          if (document.documentElement.scrollWidth > window.innerWidth)
            found.push('the page is wider than the window');
          // Do, Later and No keep one line together.
          const choices = [...element.querySelectorAll('button[aria-keyshortcuts]')].map((choice) =>
            Math.round(choice.getBoundingClientRect().top),
          );
          if (new Set(choices).size > 1) found.push('the three choices break across lines');
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const words = node.textContent?.trim() ?? '';
            // A sentence of help may wrap; a control's words may not.
            if (words === '' || node.parentElement?.closest('button, [role="group"]') === null)
              continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
            if (lines.size > 1) found.push(`“${words}” wraps`);
          }
          return found;
        });
        expect(broken, state).toEqual([]);
      };
      for (const width of [390, 320]) {
        const at = `${page === english ? 'en' : 'tr'} ${String(width)}`;
        await page.setViewportSize({ width, height: 844 });
        // Opened by its address: on a phone the panel is a dialog over the shell, so the panel is what is waited for.
        await page.goto(`/w/${workspace.slug}/projects/ideas?idea=${awaiting.id}`);
        const choice = panel.getByRole('button', { name: /^(Do|Yap)$/ });
        await expect(choice).toBeVisible();
        await expectFits(choice, `${at}: the three choices`);
        await panel.getByRole('button', { name: /^(Later|Sonra)$/ }).click();
        await expect(panel.getByRole('textbox', { name: /^(Reason|Gerekçe)$/ })).toBeFocused();
        await expectFits(choice, `${at}: Later's return and its reason`);
        await page.goto(`/w/${workspace.slug}/projects/ideas?tab=decided&idea=${later.id}`);
        const reconsider = panel.getByRole('button', {
          name: /^(Reconsider now|Şimdi yeniden değerlendir)$/,
        });
        await expect(reconsider).toBeVisible();
        await expectFits(reconsider, `${at}: a Later decided`);
      }
    }
    await context.close();
  });

  test('a guest has no Fikirler: not on the rail, and its address says it is not theirs @look', async ({
    newcomer,
    world,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const owner = await newcomer('ideas-guest-owner');
    const guest = await newcomer('ideas-guest');
    const workspace = await workspaceFor(owner);
    const channel = await owner.api.post<{ id: string }>(
      `/api/workspaces/${workspace.id}/channels`,
      {
        name: `fikir-${crypto.randomUUID().slice(0, 8)}`,
      },
    );
    await admitGuest(
      world.database,
      workspace.id,
      owner.userId,
      guest.userId,
      [channel.id],
      ['projects'],
    );
    const page = await guest.page();
    await skipReleaseNotes(page.context());
    await page.goto(`/w/${workspace.slug}/projects`);
    await shellReady(page);
    await expect(
      page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: /^Ideas/ }),
    ).toHaveCount(0);
    await page.goto(`/w/${workspace.slug}/projects/ideas`);
    await expect(page.getByText('Ideas are not open to guests')).toBeVisible();
    await expectNoAxe(page.locator('html'));
  });

  test('an owner turns a Do into an epic with sub-items from its panel: refused with no sub-item, then made, and the idea is Planned @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const project = await makeProject(owner.api, workspace, 'Purlay web', {
      templateId: 'software-team',
    });
    const bug = await capture(member, workspace.id, 'Arama Türkçe karakterde sonuç vermiyor', {
      kind: 'bug',
      severity: 'high',
    });
    await owner.api.post(`/api/workspaces/${workspace.id}/ideas/${bug.id}/decision`, {
      value: 'do',
      reason: 'Türkçe kullanıcıların ilk denediği şey arama',
      basedOn: null,
    });
    const page = await owner.page();
    if (isNarrow(page)) await page.setViewportSize(PHONE);
    await openIdeas(page, workspace.slug, '?tab=decided');
    await rowOf(page, bug.title).click();
    const panel = page.locator('[data-idea-panel]');
    await panel.getByRole('button', { name: 'Turn into work' }).click();

    // The dialog opens on its first step, the focus on the shape chosen; its two steps are named.
    const dialog = page.getByRole('dialog', { name: 'Turn into work' });
    await expect(dialog.getByRole('radio', { name: /^One item/ })).toBeFocused();
    await expect(dialog.getByRole('list', { name: 'Steps' }).getByRole('listitem')).toHaveCount(2);
    await expectNoAxe(dialog);

    // An epic with no sub-item named is refused, said, and its first sub-item takes the focus.
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('radio', { name: /^Epic with sub-items/ })).toBeFocused();
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByText('Write at least one sub-item for an epic')).toBeVisible();
    const first = dialog.getByRole('textbox', { name: 'Sub-item 1' });
    await expect(first).toBeFocused();
    await page.keyboard.type('Arama dizinini Türkçe katlamayla kur');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('textbox', { name: 'Sub-item 2' })).toBeFocused();
    await page.keyboard.type('İ, ş, ğ için arama testleri');
    await expectNoAxe(dialog);

    // The preview: the three rows in the project, the bug's severity as their priority.
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Turn into work' })).toBeFocused();
    await expect(dialog.getByText(`${project.detail.key}-?`)).toHaveCount(3);
    await expect(dialog.getByText('High, because the bug’s severity is High')).toBeVisible();
    await expectNoAxe(dialog);
    await dialog.getByRole('button', { name: 'Create 3 items' }).click();

    // Made: the toast names the epic, the panel is the idea's again with the focus on its heading, and it is Planned.
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(new RegExp(`^${project.detail.key}-\\d+ created; F-\\d+ is Planned$`)),
    ).toBeVisible();
    await expect(panel.getByRole('heading', { level: 2, name: bug.title })).toBeFocused();
    const items = await snapshotOf(owner.api, workspace.id, project.detail.id);
    const epic = items.find((each) => each.title === bug.title);
    expect(epic?.priority).toBe('high');
    expect(items.filter((each) => each.parentId === epic?.id).map((each) => each.title)).toEqual([
      'Arama dizinini Türkçe katlamayla kur',
      'İ, ş, ğ için arama testleri',
    ]);
    const planned = await owner.api.get<{ idea: Idea }>(
      `/api/workspaces/${workspace.id}/ideas/${bug.id}`,
    );
    expect(planned.idea.works.length).toBeGreaterThan(0);
    // Its address again says why it no longer turns into work.
    await page.goto(`/w/${workspace.slug}/projects/ideas?tab=decided&idea=${bug.id}&convert=work`);
    await expect(
      page.getByRole('dialog', { name: 'Turn into work' }).getByText(/has already become/),
    ).toBeVisible();
  });

  test('on a phone the convert is a sheet whose sub-items are removed with a finger’s 44 px', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const { owner, workspace } = await aPlace(newcomer);
    await makeProject(owner.api, workspace, 'Purlay web', { templateId: 'software-team' });
    const idea = await capture(owner, workspace.id, 'Projeyi şablon olarak kaydet');
    await owner.api.post(`/api/workspaces/${workspace.id}/ideas/${idea.id}/decision`, {
      value: 'do',
      reason: 'Yeni müşteri kurulumlarının yarısı bu adımda takılıyor',
      basedOn: null,
    });
    const page = await owner.page();
    await page.setViewportSize(PHONE);
    // The screen first, then the convert's address: on a phone the sheet hides the screen's heading the helper waits for.
    await openIdeas(page, workspace.slug);
    await page.goto(`/w/${workspace.slug}/projects/ideas?tab=decided&idea=${idea.id}&convert=work`);
    const sheet = page.getByRole('dialog', { name: 'Turn into work' });
    await sheet.getByRole('radio', { name: /^Epic with sub-items/ }).click();
    await sheet.getByRole('button', { name: 'Add sub-item' }).click();
    const removes = sheet.getByRole('button', { name: /^Remove sub-item/ });
    await expect(removes).toHaveCount(2);
    for (const remove of await removes.all()) {
      const box = await remove.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    // Nothing on the sheet runs past its sides.
    expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });
});

test.describe('Fikirler, photographed', () => {
  test('Awaiting and an idea’s panel, wide and on a phone @look', async ({ newcomer, world }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    nameAs(world.database, owner.userId, `ayse-${owner.userId.slice(0, 6)}`, 'Ayşe Yılmaz');
    nameAs(world.database, member.userId, `mert-${member.userId.slice(0, 6)}`, 'Mert Kaya');
    const template = await capture(member, workspace.id, 'Projeyi şablon olarak kaydet');
    await capture(member, workspace.id, 'Arama Türkçe karakterde sonuç vermiyor', {
      kind: 'bug',
      severity: 'high',
    });
    await capture(owner, workspace.id, 'Görev listesini CSV olarak dışa aktar');
    await owner.api.put(`/api/workspaces/${workspace.id}/ideas/${template.id}/score`, {
      impact: 3,
      effort: 2,
      confidence: 3,
    });
    const page = await owner.page();
    if (isNarrow(page)) await page.setViewportSize(PHONE);
    await openIdeas(page, workspace.slug);
    await expect(rowOf(page, template.title)).toBeVisible();
    // The times move with the clock, and a face's tint comes from its handle, which holds the run's own user id: both masked.
    const times = page.locator('[data-idea-row] time');
    const faces = page.locator('[data-idea-row] .text-face-ink');
    await page.mouse.move(0, 0);
    // Soft: the test still fails, once the panel's picture was compared too.
    await expect.soft(page.getByRole('main')).toHaveScreenshot('ideas-awaiting.png', {
      ...STILL,
      mask: [times, faces],
    });
    await rowOf(page, template.title).click();
    const panel = page.locator('[data-idea-panel]');
    await expect(panel.getByRole('heading', { level: 2, name: template.title })).toBeFocused();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await expect(panel).toHaveScreenshot('ideas-panel.png', {
      ...STILL,
      // The byline's time moves with the clock (its face's initials come first in the same line).
      mask: [panel.getByText(/Mert Kaya, /)],
    });
  });
});
