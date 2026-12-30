/**
 * The kinds of notification are declared by the modules that send them (`notifications` in the manifest, D-265), and three
 * other places say the same thing: the wire's `NotificationType`, `NEEDS_YOU` (what the badge, the title and a push count),
 * and the database's `notification_type`. A kind added to one and not to the declaration, or the other way, fails here
 * instead of reaching a person as a notification no screen knows how to say.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { NEEDS_YOU, NotificationType, REPORT_NOTIFICATION_KINDS } from '@purlay/types';
import { bundledModules, type BundledModule } from './composition';

const carried: readonly BundledModule[] = bundledModules;
const declared = carried.flatMap((module) => module.manifest.notifications ?? []);
/** Chat's kinds are the wire's `NotificationType`, `NEEDS_YOU` and the database's enum; another module's are its own (D-286), and
 * so is the waiting report chat tells of through the core's inbox (D-479), which is about no message in a channel. */
const throughTheInbox: readonly { readonly type: string }[] = REPORT_NOTIFICATION_KINDS;
const chatKinds = carried
  .filter((module) => module.manifest.id === 'chat')
  .flatMap((module) => module.manifest.notifications ?? [])
  .filter((kind) => !throughTheInbox.some((own) => own.type === kind.type));
const sorted = (names: Iterable<string>): string[] => [...names].sort();

/** The values of the database's enum, as the generated types name them. */
const databaseKinds = (): string[] => {
  const text = readFileSync(join(import.meta.dir, '../../../packages/db/src/schema.ts'), 'utf8');
  const line = /export type NotificationType = ([^;]+);/.exec(text)?.[1] ?? '';
  return [...line.matchAll(/"([a-z_]+)"/g)].map((match) => match[1] ?? '');
};

/** The pushed kinds of what nobody did: an item that repeats, made on its day (D-521). */
const NAMES_NOBODY: ReadonlySet<string> = new Set(['work_item_repeated', 'work_item_reminder']);

describe('the kinds of notification', () => {
  test('of chat are the wire’s and the database’s, each declared once, and no other module’s is one of them', () => {
    const wire = NotificationType.anyOf.map((type) => type.const);
    expect(sorted(chatKinds.map((kind) => kind.type))).toEqual(sorted(wire));
    expect(sorted(databaseKinds())).toEqual(sorted(wire));
    expect(new Set(declared.map((kind) => kind.type)).size).toBe(declared.length);
    const others = declared.filter((kind) => !chatKinds.includes(kind));
    expect(others.map((kind) => kind.type)).toContain('work_item_assigned');
    expect(others.filter((kind) => wire.some((type) => type === kind.type))).toEqual([]);
  });

  test('a waiting report is told through the inbox, pushed, and is not one of the wire’s (D-479)', () => {
    expect(declared.find((kind) => kind.type === 'content_reported')).toMatchObject({
      needsYou: true,
      pushed: true,
    });
    expect(sorted(databaseKinds())).not.toContain('content_reported');
  });

  test('that need the person are `NEEDS_YOU`, in its order', () => {
    expect(chatKinds.filter((kind) => kind.needsYou).map((kind) => kind.type)).toEqual([
      ...NEEDS_YOU,
    ]);
  });

  test('that need the person are pushed, so a push never tells less than the badge counts', () => {
    expect(declared.filter((kind) => kind.needsYou && !kind.pushed)).toEqual([]);
  });

  test('that are pushed and not chat’s have words, in both languages, from the module that declares them', () => {
    for (const module of carried.filter((one) => one.manifest.id !== 'chat')) {
      for (const kind of (module.manifest.notifications ?? []).filter((one) => one.pushed)) {
        for (const locale of ['en', 'tr'] as const) {
          const subject = '0199155c-8100-7b7f-8c11-2a4d3f9e1b80';
          const saying = module.noticeWords?.(kind.type, locale, 'Ada', subject);
          expect(saying?.body, `${kind.type} in ${locale}`).toMatch(
            NAMES_NOBODY.has(kind.type) ? /^[^{}]+$/ : /Ada/,
          );
          // A place in the workspace, and at most one parameter naming the subject it opens.
          expect(saying?.path, kind.type).toMatch(
            /^[a-z][a-z-]*(?:\/[a-z][a-z-]*)*(?:\?[a-z]+=[0-9a-f-]{36})?$/,
          );
        }
      }
    }
  });

  test('of another module that the person is told of are counted by the inbox’s dot and pushed (D-286)', () => {
    const assigned = declared.find((kind) => kind.type === 'work_item_assigned');
    expect(assigned).toMatchObject({ needsYou: true, pushed: true, mailed: false });
  });
});
