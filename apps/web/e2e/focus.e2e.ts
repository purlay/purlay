/**
 * Focus is always visible (`UX.md` §7, #64): every stop the keyboard reaches, in the shell and in a
 * channel with a thread open, draws a ring at least the focus stroke wide — on itself, or on the
 * box that holds it when the box draws the ring for its field (`focus-within`, the composer).
 *
 * A rule held by remembering is a wish (CONTRIBUTING §6.2): an `outline-none` added without a ring
 * to replace it fails here, wherever it is, instead of in somebody's keyboard months later.
 */
import type { Page } from '@playwright/test';
import { contrastRatio } from '@purlay/tokens/contrast';
import { expect, test } from './fixtures';
import {
  onEngine,
  openNav,
  RING_OFFSET_OF,
  shellReady,
  shellRingOfFocused,
  WEBKIT_TAB,
} from './support';

/** What the focused element shows, measured in the page: a ring on it or on one of its two parents. */
const ringOfFocused = async (
  page: Page,
): Promise<{ what: string; ring: number; besideItsLine: boolean }> =>
  await page.evaluate(() => {
    const element = document.activeElement;
    // Past the last stop the browser hands focus to the page itself: not a stop.
    if (!(element instanceof HTMLElement) || element === document.body) {
      return { what: 'nothing', ring: 0, besideItsLine: false };
    }
    const width = (node: Element): number => {
      const style = getComputedStyle(node);
      return style.outlineStyle === 'none' ? 0 : Number.parseFloat(style.outlineWidth);
    };
    // The composer's card draws the focus of the box inside it, however deep the box is: its edge turned the focus colour
    // and thickened, an outline laid over its hairline (D-467).
    const composerEdge = ((): number => {
      const card = element.closest<HTMLElement>('[data-composer-card]');
      return card === null ? 0 : width(card);
    })();
    const ring = Math.max(
      width(element),
      element.parentElement === null ? 0 : width(element.parentElement),
      element.parentElement?.parentElement == null ? 0 : width(element.parentElement.parentElement),
      composerEdge,
    );
    const name = element.getAttribute('aria-label') ?? element.textContent.trim().slice(0, 40);
    // An element with a line of its own that keeps the ring outside it, a gap between: two lines, which
    // reads as a mistake. The ring takes the line's place (the composer's way) — it is not offset outward.
    const own = getComputedStyle(element);
    // A line drawn in the element's own fill (a filled button's) is not a second line: the ring beside it is the only edge.
    const hasLine = ['Top', 'Right', 'Bottom', 'Left'].some(
      (side) =>
        Number.parseFloat(own.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
        own.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none' &&
        own.getPropertyValue(`border-${side.toLowerCase()}-color`) !== own.backgroundColor,
    );
    const besideItsLine =
      hasLine && own.outlineStyle !== 'none' && Number.parseFloat(own.outlineOffset) > 0;
    return { what: `${element.tagName.toLowerCase()} "${name}"`, ring, besideItsLine };
  });

test.describe('focus', () => {
  test('the skip link is wholly out of the window until it is focused, and then inside it @look', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const link = page.getByRole('link', { name: /skip to the conversation/i });
    // Not at the edge with its bottom border showing: over a dialog's scrim that was a stray line.
    const resting = await link.boundingBox();
    expect(resting === null ? 0 : resting.y + resting.height).toBeLessThanOrEqual(0);
    await link.focus();
    const shown = await link.boundingBox();
    expect(shown === null ? -1 : shown.y).toBeGreaterThanOrEqual(0);
    // It opens over the workspace's blue tile, and its 2px ring lies on a ground of the link's own: what is painted under the
    // ring, on every side, is a filled box drawn for the link alone, never the tile, the sidebar or the page.
    const foreign = await link.evaluate((element) => {
      const own = element.getBoundingClientRect();
      const across = [own.left - 1, own.left + own.width / 2, own.right + 1];
      const down = [own.top - 1, own.top + own.height / 2, own.bottom + 1];
      const round = across.flatMap((x, column) =>
        down.flatMap((y, row) => (column === 1 && row === 1 ? [] : [[x, y] as const])),
      );
      return round.flatMap(([x, y]) => {
        const under = document.elementFromPoint(x, y);
        const filled =
          under !== null && getComputedStyle(under).backgroundColor !== 'rgba(0, 0, 0, 0)';
        const forTheLink =
          under !== null &&
          under !== element &&
          under.contains(element) &&
          under.textContent === element.textContent;
        return filled && forTheLink
          ? []
          : [`${String(x)},${String(y)}: ${under?.tagName ?? 'nothing'}`];
      });
    });
    expect(foreign).toEqual([]);
  });

  test('every Tab stop in a channel with a thread open shows a ring @look', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    test.skip(
      onEngine(test.info(), 'webkit', 'firefox'),
      `past the last element Firefox under Playwright keeps focus on it rather than going round (docs/spikes/cross-browser.md); and ${WEBKIT_TAB}`,
    );
    const made = await room({ members: ['dogancan', 'carol'] });
    const root = await api('carol').say(made.id, 'a question with an answer?');
    await api('carol').say(made.id, 'the answer', { parentId: root.id });
    await signIn();
    await page.goto(`${made.path}?thread=${root.id}`);
    await shellReady(page);
    await expect(page.locator(`[data-thread-root="${root.id}"]`)).toBeVisible();

    const unringed: string[] = [];
    const doubled: string[] = [];
    const seen = new Set<string>();
    for (let press = 0; press < 60; press++) {
      await page.keyboard.press('Tab');
      const stop = await ringOfFocused(page);
      if (stop.what === 'nothing' || seen.has(stop.what)) continue;
      seen.add(stop.what);
      if (stop.ring < 2) unringed.push(`${stop.what} (${String(stop.ring)}px)`);
      if (stop.besideItsLine) doubled.push(stop.what);
    }
    // Enough of the page was crossed for the answer to mean something. On a narrow window the
    // thread panel covers the channel and what it covers is out of the Tab order (D-122), so the
    // page is the panel: its own controls were all reached, and nothing else was counted.
    if (test.info().project.name.includes('narrow')) {
      for (const control of [
        'button "Close thread"',
        'button "Resolve',
        'textarea "Message a thread in',
      ]) {
        const reached = [...seen].some((stop) => stop.startsWith(control));
        expect(reached, `${control} was not reached: ${[...seen].join(', ')}`).toBe(true);
      }
      expect(seen.size).toBeGreaterThan(4);
    } else {
      expect(seen.size).toBeGreaterThan(10);
    }
    expect(unringed).toEqual([]);
    // One line, not a line and a ring beside it.
    expect(doubled).toEqual([]);
  });

  test('every element already holds the ring colour, so a ring never fades in from the text colour @look', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    // An outline's colour starts as the text's own, and `transition-colors` animates `outline-color`: a ring switched
    // on by `:focus-visible` faded from near-black (light) or near-white (dark) to the blue, flashing the wrong colour at
    // every Tab stop. The browser tests run with reduced motion, so the fade itself cannot be seen here; what makes it
    // possible can: an element whose colour is not the ring's *before* it is focused. Held for the elements that take
    // focus, and again after a pointer press, which switches the ring off with a rule of its own.
    const colours = async (): Promise<{ expected: string; stray: string[]; counted: number }> =>
      await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--focus-ring)';
        document.body.append(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        const stops = [
          ...document.querySelectorAll<HTMLElement>(
            'a[href], button, input, textarea, select, [tabindex]',
          ),
        ];
        // The ring's own colour where the element sits: Projects' surfaces, the rail and the left menu among them, name
        // their own (`work-type`), so each element is held to the ring of the place it is in. A filled control may name one
        // other, the ring that shows on a fill (`work-on-fill`), and is then held to that one exactly.
        const ringWhere = (element: HTMLElement): string => {
          const own = getComputedStyle(element);
          const onFill =
            own.getPropertyValue('--focus-ring') === own.getPropertyValue('--focus-on-fill');
          const place = document.createElement('span');
          place.style.color = onFill ? 'var(--focus-on-fill)' : 'var(--focus-ring)';
          (element.parentElement ?? document.body).append(place);
          const colour = getComputedStyle(place).color;
          place.remove();
          return colour;
        };
        const stray = stops
          .filter((element) => getComputedStyle(element).outlineColor !== ringWhere(element))
          .map(
            (element) =>
              `${element.tagName.toLowerCase()} ${getComputedStyle(element).outlineColor}`,
          );
        return { expected, stray: [...new Set(stray)], counted: stops.length };
      });
    const before = await colours();
    expect(before.counted).toBeGreaterThan(10);
    expect(before.stray).toEqual([]);

    // A stop the keyboard reached, then a pointer press: the rule that withholds the ring from it must leave its colour.
    await page.keyboard.press('Tab');
    const reached = await page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return null;
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, colour: style.outlineColor };
    });
    // The Tab landed on a stop and drew its ring, in the ring's colour (Firefox's own focus ring resets it unless
    // the rule says it again): what the pointer press then withholds was really there.
    expect(reached).toEqual({ style: 'solid', colour: before.expected });
    await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    await expect(page.locator('html')).toHaveAttribute('data-pointer', '');
    const hidden = await page.evaluate(() => {
      const element = document.activeElement;
      return element === null ? null : getComputedStyle(element).outlineStyle;
    });
    expect(hidden).toBe('none');
    const after = await colours();
    expect(after.stray).toEqual([]);
  });

  test('the feed is one Tab stop: its row, then that row’s own controls, then the composer (D-168) @look', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    test.skip(onEngine(test.info(), 'webkit'), WEBKIT_TAB);
    const made = await room({ members: ['dogancan', 'carol'] });
    const older = await api('carol').say(
      made.id,
      'see https://example.com/older and\n```ts\nconst a = 1;\n```',
    );
    await api('carol').react(older.id, '👀');
    const newest = await api('carol').say(made.id, 'the newest, with https://example.com/newest');
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const composer = page.getByRole('textbox', { name: /^Message/ });
    const row = (id: string): ReturnType<Page['locator']> =>
      page.locator(`[data-message-row][data-message-id="${id}"]`);
    const where = async (): Promise<string> =>
      await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) return 'nothing';
        const holder = active.closest<HTMLElement>('[data-message-row]');
        if (holder === active) return `row ${active.dataset['messageId'] ?? ''}`;
        if (active.matches('textarea')) return 'composer';
        const name = active.getAttribute('aria-label') ?? active.textContent.trim().slice(0, 40);
        return holder === null ? `outside ${name}` : `${holder.dataset['messageId'] ?? ''} ${name}`;
      });

    // Both messages drawn whole before the walk starts: a feed still loading has no row to land on.
    await expect(
      row(newest.id).getByRole('link', { name: 'https://example.com/newest' }),
    ).toBeVisible();
    await expect(row(older.id).locator('pre')).toBeVisible();
    // Shift+Tab from the composer: the feed's row, then out of the feed.
    await composer.focus();
    // The formatting row is one stop between them (a toolbar, D-181): the arrows walk its buttons.
    await page.keyboard.press('Shift+Tab');
    expect(await where()).toBe('outside Bold');
    await page.keyboard.press('Shift+Tab');
    expect(await where()).toBe(`row ${newest.id}`);
    expect((await ringOfFocused(page)).ring).toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Shift+Tab');
    expect(await where()).toMatch(/^outside /);
    // Tab back in: the row, its link, its bar, the composer — nothing of the older message.
    await page.keyboard.press('Tab');
    expect(await where()).toBe(`row ${newest.id}`);
    const walk: string[] = [];
    for (let press = 0; press < 12; press++) {
      await page.keyboard.press('Tab');
      const stop = await where();
      walk.push(stop);
      if (stop === 'composer') break;
      expect((await ringOfFocused(page)).ring, stop).toBeGreaterThanOrEqual(2);
    }
    expect(walk.at(-1)).toBe('composer');
    expect(walk[0]).toContain('example.com/newest');
    expect(walk.filter((stop) => stop.startsWith(older.id))).toEqual([]);

    // ↑ to the older message: Tab walks its link, its code block and its chip, and only those.
    await page.keyboard.press('Shift+Tab');
    expect(await where()).toBe('outside Bold');
    await page.keyboard.press('Shift+Tab');
    expect(await where()).toBe(`row ${newest.id}`);
    await page.keyboard.press('ArrowUp');
    expect(await where()).toBe(`row ${older.id}`);
    const inOlder: string[] = [];
    for (let press = 0; press < 14; press++) {
      await page.keyboard.press('Tab');
      const stop = await where();
      inOlder.push(stop);
      if (stop === 'composer') break;
      expect((await ringOfFocused(page)).ring, stop).toBeGreaterThanOrEqual(2);
    }
    expect(inOlder.at(-1)).toBe('composer');
    expect(inOlder[0]).toContain('example.com/older');
    expect(inOlder.some((stop) => stop.includes('Copy code'))).toBe(true);
    expect(inOlder.some((stop) => stop.includes('👀'))).toBe(true);
    expect(inOlder.filter((stop) => stop.startsWith(newest.id))).toEqual([]);

    // The pointer is not the keyboard: the newest message's link, out of the Tab order now, still opens.
    await composer.focus();
    const link = row(newest.id).getByRole('link', { name: 'https://example.com/newest' });
    await expect(link).toHaveAttribute('tabindex', '-1');
    await page.context().route('https://example.com/**', (route) => route.fulfill({ body: 'ok' }));
    const [opened] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    expect(opened.url()).toContain('example.com/newest');
    await opened.close();
  });

  test('the composer’s focused edge is the message editor’s: the focus colour, 2px over its hairline, at least 3:1, nothing moved, and drawn under forced colours (D-467) @look', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await room({ members: ['dogancan', 'carol'] });
    const mine = await api('dogancan').say(made.id, `a line to edit in ${made.name}`);
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const composer = page.getByRole('textbox', { name: /^Message/ });

    /** What a box draws as its edge, and over what: its own fill inside, the first painted ground outside. */
    interface Edge {
      readonly style: string;
      readonly width: string;
      readonly offset: string;
      readonly colour: string;
      readonly hex: string;
      readonly inside: string;
      readonly outside: string;
      readonly box: readonly number[];
    }
    const edgeOf = async (selector: 'card' | 'focused'): Promise<Edge> =>
      await page.evaluate((which) => {
        const element =
          which === 'card'
            ? document.querySelector<HTMLElement>('[data-composer-card]')
            : (document.activeElement as HTMLElement | null);
        if (element === null) throw new Error(`no ${which} element`);
        const hex = (value: string): string => {
          const [r = 0, g = 0, b = 0] = (/rgba?\(([^)]+)\)/.exec(value)?.[1] ?? '')
            .split(/[\s,/]+/)
            .filter((part) => part !== '')
            .map(Number);
          return `#${[r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
        };
        const painted = (start: Element | null): string => {
          for (let node = start; node !== null; node = node.parentElement) {
            const fill = getComputedStyle(node).backgroundColor;
            if (!/rgba\([^)]*,\s*0\)$/.test(fill) && fill !== 'transparent') return hex(fill);
          }
          return '#ffffff';
        };
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return {
          style: style.outlineStyle,
          width: style.outlineWidth,
          offset: style.outlineOffset,
          colour: style.outlineColor,
          hex: hex(style.outlineColor),
          inside: painted(element),
          outside: painted(element.parentElement),
          box: [box.x, box.y, box.width, box.height].map(Math.round),
        };
      }, selector);

    // A channel opens with the composer focused: let it go first, to see the card at rest.
    await expect(composer).toBeFocused();
    await composer.blur();
    const resting = await edgeOf('card');
    expect(resting.style).toBe('none');
    await composer.click();
    const focused = await edgeOf('card');
    expect({ style: focused.style, width: focused.width, offset: focused.offset }).toEqual({
      style: 'solid',
      width: '2px',
      offset: '-2px',
    });
    // Drawn over its hairline from inside: the card is where it was, as large as it was.
    expect(focused.box).toEqual(resting.box);
    // WCAG 1.4.11: a focus indicator at least 3:1 against what it sits on, inside and out.
    expect(contrastRatio(focused.hex, focused.inside)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(focused.hex, focused.outside)).toBeGreaterThanOrEqual(3);

    // The message editor: the same edge, the same colour.
    const row = page.locator(`[data-message-id="${mine.id}"]`);
    await row.hover();
    await row.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(row.locator('textarea')).toBeFocused();
    const editor = await edgeOf('focused');
    expect({
      style: editor.style,
      width: editor.width,
      offset: editor.offset,
      colour: editor.colour,
    }).toEqual({
      style: focused.style,
      width: focused.width,
      offset: focused.offset,
      colour: focused.colour,
    });
    await page.keyboard.press('Escape');

    // Forced colours draw no shadow and repaint every colour: the edge is still an outline, in the system's highlight.
    await page.emulateMedia({ forcedColors: 'active' });
    await composer.click();
    const forced = await edgeOf('card');
    expect({ style: forced.style, width: forced.width }).toEqual({ style: 'solid', width: '2px' });
    const highlight = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'Highlight';
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect(forced.colour).toBe(highlight);
    await page.emulateMedia({ forcedColors: 'none' });
  });

  test('a filled control’s ring shows on its own fill: Send, and a checked box, at least 3:1, hovered too @look', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    /** The ring of the focused control and the fill it is drawn on: both rings here are inset, so the fill is all they lie on. */
    const onItsFill = async (): Promise<{
      style: string;
      offset: string;
      ratio: number;
      onGround: number;
    }> => {
      const drawn = await page.evaluate(() => {
        const element = document.activeElement;
        if (element === null) throw new Error('nothing is focused');
        const style = getComputedStyle(element);
        const hex = (colour: string): string => {
          const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(colour);
          if (channels === null) throw new Error(`not an opaque colour: ${colour}`);
          return `#${channels
            .slice(1)
            .map((channel) => Number(channel).toString(16).padStart(2, '0'))
            .join('')}`;
        };
        // What the control lies on: the first ground above it that is painted.
        let under = element.parentElement;
        while (under !== null && getComputedStyle(under).backgroundColor === 'rgba(0, 0, 0, 0)')
          under = under.parentElement;
        if (under === null) throw new Error('nothing is painted under the control');
        return {
          style: style.outlineStyle,
          offset: style.outlineOffset,
          ring: hex(style.outlineColor),
          fill: hex(style.backgroundColor),
          ground: hex(getComputedStyle(under).backgroundColor),
        };
      });
      return {
        style: drawn.style,
        offset: drawn.offset,
        ratio: contrastRatio(drawn.ring, drawn.fill),
        onGround: contrastRatio(drawn.ring, drawn.ground),
      };
    };

    await page.getByRole('textbox', { name: /^Message/ }).fill('words to send');
    const send = page
      .locator('[data-composer-card]')
      .getByRole('button', { name: 'Send', exact: true });
    await expect(send).toHaveAttribute('aria-disabled', 'false');
    // A key first: the ring is the keyboard's, and a focus given by script follows what was used last.
    await page.keyboard.press('Shift');
    await send.focus();
    const resting = await onItsFill();
    expect({ style: resting.style, offset: resting.offset }).toEqual({
      style: 'solid',
      offset: '-2px',
    });
    expect(resting.ratio, 'Send at rest').toBeGreaterThanOrEqual(3);
    await send.hover();
    expect((await onItsFill()).ratio, 'Send hovered').toBeGreaterThanOrEqual(3);

    const sidebar = await openNav(page);
    await sidebar.getByRole('button', { name: 'New channel' }).click();
    const box = page.getByRole('dialog', { name: 'New channel' }).getByRole('checkbox');
    await box.focus();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    const checked = await onItsFill();
    // On the box with no gap, so it touches the fill and lies on the ground around it: it shows on both.
    expect({ style: checked.style, offset: checked.offset }).toEqual({
      style: 'solid',
      offset: '0px',
    });
    expect(checked.ratio, 'a checked box').toBeGreaterThanOrEqual(3);
    expect(checked.onGround, 'the ground a checked box lies on').toBeGreaterThanOrEqual(3);
  });

  test('a conversation’s name draws its whole ring on itself, though its heading cuts a long name @look', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    // The heading cuts a long name short, and it once cut the name's ring away on every side.
    const name = page.getByRole('heading', { level: 1 }).getByRole('button');
    await page.keyboard.press('Shift');
    await name.focus();
    const ring = await shellRingOfFocused(page);
    expect({ offset: ring?.offset, cut: ring?.cut }).toEqual({ offset: '0px', cut: [] });
  });

  test('in chat the shell’s rail and sidebar head draw the ring on each control, and chat’s own rows keep theirs inward @look', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const sidebar = await openNav(page);
    // The rail is shell chrome Chat shares with Projects (owner, 2026-12-04): every place a lone control, offset 0, whole.
    await page
      .getByRole('navigation', { name: 'Places' })
      .getByRole('link', { name: 'Chat' })
      .focus();
    const rail: string[] = [];
    for (let step = 0; step < 20; step++) {
      const ring = await shellRingOfFocused(page);
      if (ring?.stop !== 'rail') break;
      expect(ring.offset, `the rail's “${ring.name}”`).toBe(RING_OFFSET_OF.rail);
      expect(ring.cut, `the rail's “${ring.name}”: nothing cuts it`).toEqual([]);
      rail.push(ring.name);
      await page.keyboard.press('Tab');
    }
    expect(rail.length, `the rail's stops: ${rail.join(', ')}`).toBeGreaterThan(3);
    // The head band: the workspace's name, Hide sidebar (or Close navigation in the drawer), Sidebar options.
    await sidebar.getByRole('button', { name: /Switch workspace$/ }).focus();
    const head: string[] = [];
    for (let step = 0; step < 6; step++) {
      const ring = await shellRingOfFocused(page);
      if (ring?.stop !== 'head') break;
      expect(ring.offset, `the head's “${ring.name}”`).toBe(RING_OFFSET_OF.head);
      expect(ring.cut, `the head's “${ring.name}”: nothing cuts it`).toEqual([]);
      head.push(ring.name);
      await page.keyboard.press('Tab');
    }
    expect(head.length, `the head's stops: ${head.join(', ')}`).toBe(3);
    // Chat's channel list is its own and unchanged until its redesign: a channel's row draws the ring 2px inward.
    // The row can sit far down a list every earlier test added a room to. WebKit scrolls a focused element into view a moment
    // after `focus()` returns (measured: the list still at 0 right after it, the row thousands of pixels below), so the ring is
    // measured once the row is in the window, as a person would see it (#1841).
    const row = sidebar
      .getByRole('navigation', { name: 'Channels', exact: true })
      .getByRole('link', { name: new RegExp(made.name) });
    await row.focus();
    await expect(row).toBeInViewport({ ratio: 1 });
    const channel = await shellRingOfFocused(page);
    expect(channel?.offset, 'a channel row').toBe('-2px');
    expect(channel?.cut, 'a channel row: nothing cuts it').toEqual([]);
  });
});
