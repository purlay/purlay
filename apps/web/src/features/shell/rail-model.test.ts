/**
 * The rail's rule (D-437), apart from drawing: which doors there are, whose places are open under which door, which place is
 * the current page, and what sits at the foot, for every set of modules a server may run.
 */
import { describe, expect, test } from 'bun:test';
import { running } from '../../modules/registry';
import { railOf, type RailModel } from './rail-model';

const at = (route: string, search = ''): { readonly route: string; readonly search: string } => ({
  route,
  search,
});

/** What a person sees, in words: each door with its places when open, then the foot. */
const read = (rail: RailModel): string[] => [
  ...rail.groups.flatMap((group) => [
    `${group.door.label}${group.here ? ' (here)' : ''}${group.open ? ' open' : ''}`,
    ...(group.open
      ? group.items.map(
          (item) => `  ${item.entry.label}${'current' in item && item.current ? ' (current)' : ''}`,
        )
      : []),
  ]),
  ...rail.shared.map((place) => `foot ${place.entry.label}${place.current ? ' (current)' : ''}`),
];

describe('the rail with chat and projects', () => {
  const both = running(['chat', 'projects']);

  test('on a channel, Chat is open with its two places; Projects folded; Inbox and Mentions at the foot', () => {
    expect(read(railOf(both, at('channel')))).toEqual([
      'rail.chat (here) open',
      '  search.title',
      '  saved.title',
      'projects.title',
      'foot inbox.title',
      'foot inbox.category.mentions',
    ]);
  });

  test('on My work, Projects is open with its four places, My work the current page', () => {
    expect(read(railOf(both, at('projectsMine')))).toEqual([
      'rail.chat',
      'projects.title (here) open',
      '  projects.overview.title',
      '  projects.mine.title (current)',
      '  projects.none.title',
      '  search.title',
      'foot inbox.title',
      'foot inbox.category.mentions',
    ]);
  });

  test('Overview stands for New project too', () => {
    const rail = railOf(both, at('projectsNew'));
    expect(read(rail)).toContain('  projects.overview.title (current)');
    expect(rail.current).toBe(true);
  });

  test('the inbox is current on its page, Mentions on its own view of it, never both', () => {
    expect(read(railOf(both, at('inbox')))).toContain('foot inbox.title (current)');
    const mentions = read(railOf(both, at('inbox', '?category=mentions')));
    expect(mentions).toContain('foot inbox.category.mentions (current)');
    expect(mentions).toContain('foot inbox.title');
    // The inbox is chat's page: its door is open there.
    expect(mentions[0]).toBe('rail.chat (here) open');
  });

  test('on a core screen the first door is open and none is here; no place is current', () => {
    const rail = railOf(both, at('settings'));
    expect(read(rail).slice(0, 4)).toEqual([
      'rail.chat open',
      '  search.title',
      '  saved.title',
      'projects.title',
    ]);
    expect(rail.current).toBe(false);
  });

  test('the workspace’s front door is Chat’s door: Chat is here on it', () => {
    expect(read(railOf(both, at('workspace')))[0]).toBe('rail.chat (here) open');
  });
});

describe('a server that runs one module or none', () => {
  test('projects alone: its door and places, nothing of chat at the foot', () => {
    const rail = railOf(running(['projects']), at('projectsNone'));
    expect(read(rail)).toEqual([
      'projects.title (here) open',
      '  projects.overview.title',
      '  projects.mine.title',
      '  projects.none.title (current)',
      '  search.title',
    ]);
  });

  test('chat alone: one door, its places and the foot', () => {
    expect(read(railOf(running(['chat']), at('saved')))).toEqual([
      'rail.chat (here) open',
      '  search.title',
      '  saved.title (current)',
      'foot inbox.title',
      'foot inbox.category.mentions',
    ]);
  });

  test('none: no door and no place', () => {
    expect(read(railOf(running([]), at('settings')))).toEqual([]);
  });
});
