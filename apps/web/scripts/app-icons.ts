/**
 * The web application's pictures, all drawn from the owner's mark by `app-icon-art.ts` (D-485): the tab icon,
 * its waiting variant (D-148) and the installed application's pictures (D-230), which a home screen cannot take
 * as SVG. Run `bun run icons` after the mark or `app-icon-art.ts` changes; `app-icon-art.test.ts` and
 * `src/app-icons.test.ts` fail until it is run.
 *
 * - `favicon.svg`, `favicon-waiting.svg`: the small mark, and with the dot at its corner.
 * - `icon-192.png`, `icon-512.png`: the mark on its ground, rounded, for launchers that draw no shape.
 * - `icon-maskable-512.png`, `apple-touch-icon.png`: full-bleed and opaque — the launcher or iOS cuts its own
 *   shape; the maskable one is drawn smaller, inside the safe zone.
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { favicon, installedIcon, MASKABLE_SCALE, readMark, waitingFavicon } from './app-icon-art';

const PUBLIC = new URL('../public/', import.meta.url);
const mark = readMark(readFileSync(new URL('purlay-mark.svg', PUBLIC), 'utf8'));

writeFileSync(new URL('favicon.svg', PUBLIC), favicon());
writeFileSync(new URL('favicon-waiting.svg', PUBLIC), waitingFavicon());

const rounded = installedIcon(mark, { rounded: true, scale: 1 });
const ICONS = [
  { file: 'icon-192.png', size: 192, svg: rounded },
  { file: 'icon-512.png', size: 512, svg: rounded },
  {
    file: 'icon-maskable-512.png',
    size: 512,
    svg: installedIcon(mark, { rounded: false, scale: MASKABLE_SCALE }),
  },
  {
    file: 'apple-touch-icon.png',
    size: 180,
    svg: installedIcon(mark, { rounded: false, scale: 1 }),
  },
] as const;

const browser = await chromium.launch();
try {
  for (const icon of ICONS) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
    const sized = icon.svg.replace(
      '<svg ',
      `<svg width="${String(icon.size)}" height="${String(icon.size)}" `,
    );
    await page.setContent(`<style>*{margin:0}svg{display:block}</style>${sized}`);
    await page.screenshot({ path: new URL(icon.file, PUBLIC).pathname, omitBackground: true });
    await page.close();
  }
} finally {
  await browser.close();
}
