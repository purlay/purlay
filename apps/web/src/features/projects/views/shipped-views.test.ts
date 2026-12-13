import { describe, expect, test } from 'bun:test';
import { BUILT_PROJECT_VIEW_KINDS, PROJECT_VIEW_KINDS } from '@purlay/types';
import { PROJECT_VIEWS, UPCOMING_VIEWS } from './project-views';
import { SHIPPED_VIEW_KINDS } from './shipped-views';

describe('the view types this build draws (D-397)', () => {
  test('the bar draws exactly the shipped kinds, which the server accepts', () => {
    expect(PROJECT_VIEWS.map((view) => view.id)).toEqual([...SHIPPED_VIEW_KINDS]);
    for (const kind of SHIPPED_VIEW_KINDS) expect(BUILT_PROJECT_VIEW_KINDS).toContain(kind);
  });

  test('"+ View" lists every stored kind not shipped as upcoming, disabled, so a kind the server accepts early shows nothing new', () => {
    const stored: readonly string[] = PROJECT_VIEW_KINDS;
    const shipped: readonly string[] = SHIPPED_VIEW_KINDS;
    expect<readonly string[]>(UPCOMING_VIEWS.map((view) => view.id)).toEqual(
      stored.filter((kind) => !shipped.includes(kind) && kind !== 'workload'),
    );
  });

  test('Timeline (D-398) and Calendar (D-406) are drawn: a tab and a type of + View each, nothing left upcoming', () => {
    expect<readonly string[]>(SHIPPED_VIEW_KINDS).toContain('timeline');
    expect<readonly string[]>(SHIPPED_VIEW_KINDS).toContain('calendar');
    expect(UPCOMING_VIEWS).toEqual([]);
  });
});
