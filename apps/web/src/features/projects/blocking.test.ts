import { describe, expect, test } from 'bun:test';
import { blockedIds, type LinkedItem, type SnapshotItem, type WorkItemLink } from '@purlay/types';
import { NO_LINKED, blockingOf } from './blocking';
import { item } from './testing/project-world';

const blocks = (source: SnapshotItem | LinkedItem, target: SnapshotItem, n = 0): WorkItemLink => ({
  id: `10000000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  kind: 'blocks',
  sourceId: source.id,
  targetId: target.id,
});
const keyOf = 'IZM';

const far: LinkedItem = {
  id: '20000000-0000-7000-8000-000000000001',
  key: 'TED-9',
  title: 'Tedarikçi onayı',
  state: 'open',
  startsOn: null,
  dueOn: '2026-11-01',
  projectId: '30000000-0000-7000-8000-000000000001',
  projectName: 'Tedarik',
  archived: false,
};

describe('what blocks what, as every row draws it', () => {
  test('an open item with open blockers counts them, names the one due first, and each blocker counts what it holds', () => {
    const a = item(1, { dueOn: '2026-12-10' });
    const b = item(2);
    const c = item(3);
    const done = item(4, { state: 'done' });
    const links = [blocks(a, b, 1), blocks(far, b, 2), blocks(done, c, 3), blocks(b, c, 4)];
    const found = blockingOf(null, [a, b, c, done], links, [far], keyOf);
    expect(found.blockedBy.get(b.id)).toMatchObject({
      count: 2,
      first: { key: 'TED-9', title: 'Tedarikçi onayı', project: 'Tedarik' },
    });
    expect(found.blockedBy.get(b.id)?.names.map((one) => one.key)).toEqual(['TED-9', 'IZM-1']);
    // A done blocker blocks nothing; the open one still does.
    expect(found.blockedBy.get(c.id)).toMatchObject({ count: 1, first: { key: 'IZM-2' } });
    expect(found.blocks.get(a.id)).toBe(1);
    expect(found.blocks.get(b.id)).toBe(1);
    expect(found.blocks.has(done.id)).toBe(false);
  });

  test('the blocked set is the contract’s own (`blockedIds`), so the filter’s count is the chips’', () => {
    const a = item(1);
    const b = item(2);
    const c = item(3, { state: 'done' });
    const links = [blocks(a, b, 1), blocks(a, c, 2), blocks(far, a, 3)];
    const found = blockingOf(null, [a, b, c], links, [far], keyOf);
    expect(new Set(found.blockedBy.keys())).toEqual(new Set(blockedIds([a, b, c], links, [far])));
  });

  test('a change that flips no linked item is the same answer; finishing a blocker unblocks at once', () => {
    const a = item(1);
    const b = item(2);
    const lone = item(3);
    const links = [blocks(a, b, 1)];
    const first = blockingOf(null, [a, b, lone], links, NO_LINKED, keyOf);
    const renamed = { ...lone, title: 'Renamed' };
    const kept = blockingOf(first, [a, b, renamed], links, NO_LINKED, keyOf, [
      { was: lone, now: renamed },
    ]);
    expect(kept.blockedBy).toBe(first.blockedBy);
    expect(kept.blocks).toBe(first.blocks);
    const finished = { ...a, state: 'done' as const };
    const after = blockingOf(first, [finished, b, lone], links, NO_LINKED, keyOf, [
      { was: a, now: finished },
    ]);
    expect(after.blockedBy.has(b.id)).toBe(false);
    expect(after.blocks.has(a.id)).toBe(false);
  });

  test('names the blocker due first, undated ones last, and the lower key first among equal dates', () => {
    const target = item(1);
    const late = item(2, { dueOn: '2026-12-20' });
    const soon = item(3, { dueOn: '2026-12-01' });
    const undated = item(4);
    const alsoSoon = item(5, { dueOn: '2026-12-01' });
    const everyone = [target, late, soon, undated, alsoSoon];
    const links = [late, undated, soon, alsoSoon].map((from, n) => blocks(from, target, n + 1));
    const found = blockingOf(null, everyone, links, NO_LINKED, keyOf);
    expect(found.blockedBy.get(target.id)?.names.map((one) => one.key)).toEqual([
      'IZM-3',
      'IZM-5',
      'IZM-2',
    ]);
    expect(found.blockedBy.get(target.id)?.count).toBe(4);
  });

  test('puts an undated blocker after a dated one whichever way the two are compared', () => {
    const target = item(1);
    const undated = item(2);
    const dated = item(3, { dueOn: '2026-12-01' });
    const everyone = [target, undated, dated];
    const forward = blockingOf(
      null,
      everyone,
      [blocks(undated, target, 1), blocks(dated, target, 2)],
      NO_LINKED,
      keyOf,
    );
    const backward = blockingOf(
      null,
      everyone,
      [blocks(dated, target, 1), blocks(undated, target, 2)],
      NO_LINKED,
      keyOf,
    );
    expect(forward.blockedBy.get(target.id)?.first.key).toBe('IZM-3');
    expect(backward.blockedBy.get(target.id)?.first.key).toBe('IZM-3');
  });

  test('the project’s key read after the snapshot names its blockers anew, though nothing else changed', () => {
    const a = item(1);
    const b = item(2);
    const links = [blocks(a, b, 1)];
    const items = [a, b];
    const before = blockingOf(null, items, links, NO_LINKED, '');
    expect(blockingOf(before, items, links, NO_LINKED, 'IZM').blockedBy.get(b.id)?.first.key).toBe(
      'IZM-1',
    );
  });
});
