/**
 * The projects product's panels against their page, as a browser computes them, in light, dark and midnight (the owner's
 * decisions of 2026-11-30). `pairs.ts` holds the tokens' numbers; this holds that the Overview draws with those tokens: the page
 * is neutral (no blue tint: its saturation is nought) and white in light; the table stands off it (1.6:1 in the dark themes,
 * in light by its edge), its edge is seen (1.5:1), no grey band runs across it (its header and group rows are the panel's own
 * ground, rows set apart by hairlines), and every word on it holds AA.
 */
import type { ProjectDetail } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName } from './support';

const THEMES = ['light', 'dark', 'midnight'] as const;
/** In light the page is white like the panel (the owner's decision): its edge sets it apart. */
const PANEL_FROM_PAGE = { light: 1, dark: 1.6, midnight: 1.6 } as const;
const EDGE = 1.5;
const TEXT = 4.5;

/** WCAG's contrast of two computed `rgb()` colours. */
const ratio = (a: string, b: string): number => {
  const luminance = (colour: string): number => {
    const [r = 0, g = 0, bl = 0] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const channel = (value: number): number => {
      const c = value / 255;
      return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl);
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** How far a colour is from grey: 0 for a neutral one. */
const saturation = (colour: string): number => {
  const [r = 0, g = 0, b = 0] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return Math.max(r, g, b) - Math.min(r, g, b);
};

test.describe('the projects’ panels stand off their page', () => {
  test('the Overview’s table, in every theme', async ({ page, signIn, api, tenant }) => {
    await signIn('dogancan');
    const owner = api('dogancan');
    const late = await owner.post<ProjectDetail>(`/api/workspaces/${tenant.workspaceId}/projects`, {
      templateId: 'simple-list',
      name: `Geç kalan ${uniqueName('surfaces')}`,
      dueOn: '2020-01-01',
    });
    await owner.post(`/api/workspaces/${tenant.workspaceId}/work-items`, {
      title: 'Açık iş',
      projectId: late.id,
    });
    await page.goto(`/w/${tenant.slug}/projects`);
    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    for (const theme of THEMES) {
      const drawn = await page.evaluate((chosen) => {
        document.documentElement.dataset['theme'] = chosen;
        const style = (element: Element | null): CSSStyleDeclaration | null =>
          element === null ? null : getComputedStyle(element);
        const tableElement = document.querySelector('table');
        const panel = tableElement?.parentElement ?? null;
        const ground = panel?.closest('.bg-table-page') ?? null;
        const late = document.querySelector('[class*="text-table-danger-text"]');
        const muted = document.querySelector('td [class*="text-ink-muted"], td.text-ink-muted');
        return {
          page: style(ground)?.backgroundColor ?? '',
          panel: style(panel)?.backgroundColor ?? '',
          edge: style(panel)?.borderTopColor ?? '',
          head: style(document.querySelector('thead'))?.backgroundColor ?? '',
          headText: style(document.querySelector('thead th'))?.color ?? '',
          group: style(document.querySelector('tbody tr.bg-table-group'))?.backgroundColor ?? '',
          divider:
            style(document.querySelector('tbody tr[data-project-row]'))?.borderTopColor ?? '',
          ink: style(document.querySelector('[data-project-name]'))?.color ?? '',
          muted: style(muted)?.color ?? '',
          late: style(late)?.color ?? '',
        };
      }, theme);
      const say = (what: string): string => `${theme}: ${what} ${JSON.stringify(drawn)}`;
      expect(saturation(drawn.page), say('page saturation')).toBe(0);
      if (theme === 'light') expect(drawn.page, say('light page')).toBe('rgb(255, 255, 255)');
      expect(ratio(drawn.panel, drawn.page), say('panel/page')).toBeGreaterThanOrEqual(
        PANEL_FROM_PAGE[theme],
      );
      expect(ratio(drawn.edge, drawn.page), say('edge/page')).toBeGreaterThanOrEqual(EDGE);
      // No bands (the owner's decision): the header and the group rows are the panel's own ground, set apart by hairlines.
      expect(drawn.head, say('header band')).toBe(drawn.panel);
      expect(drawn.group, say('group rows')).toBe(drawn.panel);
      expect(ratio(drawn.divider, drawn.panel), say('row hairline')).toBeGreaterThan(1.1);
      for (const [name, colour] of [
        ['name', drawn.ink],
        ['muted', drawn.muted],
        ['late', drawn.late],
      ] as const) {
        for (const [ground, behind] of [
          ['panel', drawn.panel],
          ['group', drawn.group],
        ] as const) {
          expect(ratio(colour, behind), say(`${name} on ${ground}`)).toBeGreaterThanOrEqual(TEXT);
        }
      }
      expect(ratio(drawn.headText, drawn.head), say('column names')).toBeGreaterThanOrEqual(TEXT);
    }
  });
});
