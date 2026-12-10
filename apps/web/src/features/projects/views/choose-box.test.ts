import { describe, expect, test } from 'bun:test';
import { chooseBoxClasses } from './tree-row';

describe('a box that chooses rows (D-390)', () => {
  test('ticked, it fills with check-fill, which stands 3:1 on a chosen row in every theme; the accent did not in dark', () => {
    const ticked = chooseBoxClasses(true).split(' ');
    expect(ticked).toContain('bg-check-fill');
    expect(ticked).toContain('border-check-fill');
    expect(ticked).not.toContain('bg-accent');
  });

  test('empty, it is the container’s white with the checkbox’s 3:1 edge', () => {
    const empty = chooseBoxClasses(false).split(' ');
    expect(empty).toContain('border-check-edge');
    expect(empty).toContain('bg-table-surface');
  });
});
