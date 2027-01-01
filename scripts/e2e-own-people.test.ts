/**
 * The write budget is per person (`WRITE_BUDGET`), and browser tests run side by side: specs that write as the same seeded
 * person spend one budget and fall with `429`s that are no fault of their own (#3029). So a spec that speaks as the seeded
 * people either takes people of its own (`test.use({ ownPeople })`, `e2e/fixtures.ts`) or is named here. The list only
 * gets shorter: a new spec takes its own people.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join, resolve } from 'node:path';

const E2E = resolve(import.meta.dirname, '../apps/web/e2e');

/** Speaks as a seeded person: signs in as one, calls the API as one, or makes a room in their workspace. */
const AS_SEEDED = /\b(?:signIn|asPerson|tenant|apiAs|personas)\b|\b(?:api|room)\(/;
const OWN_PEOPLE = /\btest\.use\(\{\s*ownPeople:/;
/** The seeded people come from the fixtures alone: a spec on Playwright's own `test` has none. */
const FROM_FIXTURES = /from '\.\/(?:guest-)?fixtures?'/;

/** Still on the seeded people: they read the seeded world, or were not moved yet (#3029). */
const STILL_SHARED: readonly string[] = [
  'a11y',
  'about',
  'account-changed',
  'announcement',
  'attachments',
  'audit',
  'background-alerts',
  'channel-removal',
  'channel-settings',
  'chat-feed-motion',
  'chat-polish',
  'composer',
  'conversations',
  'dialogs',
  'diff',
  'draft-each-tab',
  'edges',
  'edit-history',
  'editing',
  'export',
  'feed-scale',
  'feeds',
  'focus',
  'followed',
  'forced-colours',
  'frame',
  'github',
  'hostile',
  'ideas-new-on-phone',
  'ideas-stage-bar',
  'inbox-updates',
  'inbox',
  'incidents',
  'incoming-webhooks',
  'invitations',
  'knowledge',
  'live',
  'members',
  'menu-rows',
  'message-menu',
  'modules-none',
  'modules-projects',
  'narrow',
  'native-sign-in',
  'navigation',
  'one-message-two-tabs',
  'outgoing-webhooks',
  'page-head',
  'pdf-preview',
  'performance',
  'permalinks',
  'phone-channel',
  'pins',
  'polish',
  'prerender',
  'presence',
  'private',
  'profiles',
  'projects-board-wip',
  'projects-description-foreign-write',
  'projects-dialog-title',
  'projects-labels-managed',
  'projects-none',
  'projects-overview-head',
  'projects-row-more',
  'projects-text-field',
  'projects-timeline-resize',
  'push-worker',
  'quote-code',
  'reminders',
  'retention',
  'rich-composer',
  'saved',
  'scheduled',
  'search',
  'seeded-data',
  'settings-a11y',
  'settings-resilience',
  'shared',
  'sign-in-card',
  'sign-in',
  'single-keys',
  'starred',
  'states',
  'status-clears',
  'submenu-crossing',
  'thread-back',
  'threads',
  'timed-mute',
  'tokens',
  'unavailable-buttons',
  'unread',
  'unreads',
  'unsent-each-tab',
  'update',
  'user-topic-reread',
  'visual',
  'waiting-sends',
  'web-link-previews',
];

const shared: string[] = [];
for await (const file of new Glob('*.e2e.ts').scan(E2E)) {
  const source = await Bun.file(join(E2E, file)).text();
  if (FROM_FIXTURES.test(source) && AS_SEEDED.test(source) && !OWN_PEOPLE.test(source)) {
    shared.push(file.replace('.e2e.ts', ''));
  }
}

describe('a browser spec and the seeded people’s write budget', () => {
  test('a spec that speaks as them takes its own people, or is one that did before', () => {
    // A name here: add `test.use({ ownPeople: {} })` to that spec (`others` for who else it needs).
    expect(shared.filter((name) => !STILL_SHARED.includes(name))).toEqual([]);
  });

  test('the list names no spec that has moved or gone', () => {
    // A name here: take it off the list.
    expect(STILL_SHARED.filter((name) => !shared.includes(name))).toEqual([]);
  });
});
