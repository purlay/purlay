/**
 * A walk through a page from the keyboard, looking for a ring that a box cuts: what `whole-rings.e2e.ts` and
 * `keyboard-rings-table.e2e.ts` hold the Overview to, and `projects-focus.e2e.ts` the views bar.
 */
import type { Page } from '@playwright/test';
import type { Newcomer } from './fixtures';
import { makeProject, populate } from './projects-world';

export const THEMES = ['light', 'dark'] as const;

/** The window resized, and what eases to its new width there. */
export const resize = async (
  page: Page,
  size: { readonly width: number; readonly height: number },
): Promise<void> => {
  await page.setViewportSize(size);
  await page.waitForTimeout(250);
};

export const RING_SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;
/** Boxes are fractional: a ring is cut when a clipping edge takes more than this off it. */
const CUT_SLACK = 0.5;
/** More stops than any Overview screen has: a walk ends where it began, this only bounds a walk that never does. */
export const MOST_STOPS = 200;

/**
 * A workspace of the test's own, as the Overview is drawn for a team: a staged project with work and dates, and stage-less
 * projects with long Turkish names, so Stage progress lists them and Needs attention has its "Start with" lines.
 */
export const overviewWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<Newcomer & { readonly slug: string; readonly workspaceId: string }> => {
  const person = await newcomer('rings');
  const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Halka Atölyesi',
    slug: `halka-${crypto.randomUUID().slice(0, 8)}`,
  });
  const made = await makeProject(person.api, workspace, 'Depo açılışı — İzmir', {
    leadId: person.userId,
  });
  await populate(person.api, workspace.id, made, person.userId);
  for (const name of ['Ofis taşıma', 'Çağrı merkezi yazılımının yenilenmesi ve eğitimi'])
    await makeProject(person.api, workspace, name, {
      templateId: 'simple-list',
      leadId: person.userId,
    });
  return { ...person, slug: workspace.slug, workspaceId: workspace.id };
};

/**
 * Tabs through the page from its start until the focus comes back to where it began, and names every stop whose keyboard ring
 * a box cuts: the ring is the focused box grown by its outline (width plus offset, nothing when drawn inward), and a box cuts
 * it when it clips its overflow (or paints only inside itself) and an edge of the ring lies past its padding edge, or past the
 * window's. Only boxes the focused element is laid out in can clip it: an absolutely placed element escapes every static
 * box up to its containing block, a fixed one every box up to a transformed one.
 *
 * One walk reads every theme at each stop: a theme changes how a stop is drawn, never which stops there are, and what is read
 * here (boxes, outline widths) is not eased from one theme to the next.
 */
export const ringWalk = async (
  page: Page,
  themes: readonly string[],
  where: string,
  most = MOST_STOPS,
): Promise<{ readonly cut: string[]; readonly unscrolled: string[] }> => {
  await page.evaluate(() => {
    // Where the walk begins is where it ends: a dialog opens with its first control focused.
    const seen = new WeakSet<Element>();
    if (document.activeElement !== null && document.activeElement !== document.body)
      seen.add(document.activeElement);
    Reflect.set(window, '__ringSeen', seen);
  });
  const cut: string[] = [];
  const unscrolled: string[] = [];
  for (let stop = 0; stop < most; stop++) {
    await page.keyboard.press('Tab');
    const found = await page.evaluate(
      async ({ slack, themes }) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const seen = Reflect.get(window, '__ringSeen') as WeakSet<Element>;
        const element = document.activeElement;
        const read: { cut: string[]; outside: string[] } = { cut: [], outside: [] };
        if (!(element instanceof HTMLElement) || element === document.body)
          return { again: false, ...read };
        if (seen.has(element)) return { again: true, ...read };
        seen.add(element);
        for (const theme of themes) {
          document.documentElement.dataset['theme'] = theme;
          // A control drawn by its frame (a radio hidden in its tile, `:has(input:focus-visible)`): the frame carries the ring.
          let ringed: HTMLElement | null = element;
          if (getComputedStyle(element).opacity === '0') {
            ringed = element.parentElement;
            while (ringed !== null && getComputedStyle(ringed).outlineStyle === 'none')
              ringed = ringed.parentElement;
          }
          if (ringed === null) continue;
          const style = getComputedStyle(ringed);
          const box = ringed.getBoundingClientRect();
          // Nothing drawn, or a box kept off the screen for a reader (a skip link at rest).
          if (style.outlineStyle === 'none' || box.width <= 1 || box.height <= 1) continue;
          const reach = Math.max(
            0,
            Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
          );
          const ring = {
            left: box.left - reach,
            top: box.top - reach,
            right: box.right + reach,
            bottom: box.bottom + reach,
          };
          const name = (each: Element): string =>
            `${each.tagName.toLowerCase()}${each instanceof HTMLElement && each.dataset['d'] !== undefined ? `[${each.dataset['d']}]` : ''}${typeof each.className === 'string' && each.className !== '' ? `.${each.className.split(' ').slice(0, 3).join('.')}` : ''}`;
          const label = `${name(ringed)} “${(element.getAttribute('aria-label') ?? ringed.textContent).trim().slice(0, 32)}”`;
          const cuts: string[] = [];
          const outside: string[] = [];
          const against = (
            edge: { left: number; top: number; right: number; bottom: number },
            by: string,
            axes: { x: boolean; y: boolean },
          ): void => {
            const past = (drawn: typeof ring): string[] =>
              Object.entries({
                left: axes.x ? edge.left - drawn.left : 0,
                right: axes.x ? drawn.right - edge.right : 0,
                top: axes.y ? edge.top - drawn.top : 0,
                bottom: axes.y ? drawn.bottom - edge.bottom : 0,
              })
                .filter(([, amount]) => amount > slack)
                .map(([side, amount]) => `${side} ${amount.toFixed(1)}`);
            // The control itself past the edge is not a ring with too little room: the focus left it out of view.
            const control = past({
              left: box.left,
              top: box.top,
              right: box.right,
              bottom: box.bottom,
            });
            if (control.length > 0) outside.push(`${control.join(', ')} by ${by}`);
            else {
              const sides = past(ring);
              if (sides.length > 0) cuts.push(`${sides.join(', ')} by ${by}`);
            }
          };
          let escape =
            style.position === 'absolute' || style.position === 'fixed' ? style.position : '';
          for (
            let at = ringed.parentElement;
            at !== null && at !== document.body && at !== document.documentElement;
            at = at.parentElement
          ) {
            const own = getComputedStyle(at);
            const holdsFixed = own.transform !== 'none' || own.filter !== 'none';
            if (escape === 'fixed' && !holdsFixed) continue;
            if (escape === 'absolute' && own.position === 'static' && !holdsFixed) continue;
            escape = own.position === 'absolute' || own.position === 'fixed' ? own.position : '';
            const paints = /paint|strict|content/.test(own.contain);
            const axes = {
              x: paints || own.overflowX !== 'visible',
              y: paints || own.overflowY !== 'visible',
            };
            if (!axes.x && !axes.y) continue;
            const frame = at.getBoundingClientRect();
            const left = frame.left + at.clientLeft;
            const top = frame.top + at.clientTop;
            against(
              { left, top, right: left + at.clientWidth, bottom: top + at.clientHeight },
              name(at),
              axes,
            );
          }
          against(
            {
              left: 0,
              top: 0,
              right: document.documentElement.clientWidth,
              bottom: document.documentElement.clientHeight,
            },
            'the window',
            { x: true, y: true },
          );
          if (cuts.length > 0) read.cut.push(`${theme}: ${label}: ${cuts.join('; ')}`);
          if (outside.length > 0) read.outside.push(`${theme}: ${label}: ${outside.join('; ')}`);
        }
        return { again: false, ...read };
      },
      { slack: CUT_SLACK, themes },
    );
    if (found.again) break;
    cut.push(...found.cut.map((each) => `${where}, ${each}`));
    unscrolled.push(...found.outside.map((each) => `${where}, ${each}`));
  }
  return { cut, unscrolled };
};
