/**
 * The rail's rule (D-438), apart from drawing: which doors there are and which is here, and whose places stand under the
 * hairline, which place is the current page, for every set of modules a server may run. Chat's places are v0.14.0's, in its
 * order; a Projects screen draws Projects' places and nothing of chat's.
 */
import { describe, expect, test } from 'bun:test';
import { running } from '../../modules/registry';
import { railOf, type RailModel } from './rail-model';

const at = (route: string, search = ''): { readonly route: string; readonly search: string } => ({
  route,
  search,
});

/** What a person sees, in words: the doors, the hairline, then the open module's places. */
const read = (rail: RailModel): string[] => [
  ...rail.doors.map((door) => `${door.entry.label}${door.here ? ' (here)' : ''}`),
  '—',
  ...rail.places.map(
    (item) => `${item.entry.label}${'current' in item && item.current ? ' (current)' : ''}`,
  ),
];

describe('the rail with chat and projects', () => {
  const both = running(['chat', 'projects']);

  test('on a channel, chat’s four places of v0.14.0 in their order: Inbox, Search, Mentions, Saved', () => {
    expect(read(railOf(both, at('channel')))).toEqual([
      'rail.chat (here)',
      'projects.title',
      '—',
      'inbox.title',
      'search.title',
      'inbox.category.mentions',
      'saved.title',
    ]);
  });

  test('on My work, Projects’ five places and nothing of chat’s, My work the current page', () => {
    expect(read(railOf(both, at('projectsMine')))).toEqual([
      'rail.chat',
      'projects.title (here)',
      '—',
      'projects.overview.title',
      'projects.mine.title (current)',
      'projects.none.title',
      'projects.ideas.title',
      'search.title',
    ]);
  });

  test('Fikirler is a full member’s place: a guest’s rail goes without it, and it is current on its page (D-451)', () => {
    expect(read(railOf(both, at('projectsMine'), { guest: true }))).not.toContain(
      'projects.ideas.title',
    );
    expect(read(railOf(both, at('projectsIdeas')))).toContain('projects.ideas.title (current)');
  });

  test('Overview stands for New project too', () => {
    expect(read(railOf(both, at('projectsNew')))).toContain('projects.overview.title (current)');
  });

  test('the inbox is current on its page, Mentions on its own view of it, never both', () => {
    expect(read(railOf(both, at('inbox')))).toContain('inbox.title (current)');
    const mentions = read(railOf(both, at('inbox', '?category=mentions')));
    expect(mentions).toContain('inbox.category.mentions (current)');
    expect(mentions).toContain('inbox.title');
    expect(mentions[0]).toBe('rail.chat (here)');
  });

  test('on a core screen chat’s places stand, as in v0.14.0, and no door is here; no place is current', () => {
    expect(read(railOf(both, at('settings')))).toEqual([
      'rail.chat',
      'projects.title',
      '—',
      'inbox.title',
      'search.title',
      'inbox.category.mentions',
      'saved.title',
    ]);
  });

  test('the workspace’s front door is Chat’s door: Chat is here on it', () => {
    expect(read(railOf(both, at('workspace')))[0]).toBe('rail.chat (here)');
  });
});

describe('a server that runs one module or none', () => {
  test('projects alone: its door and places, nothing of chat', () => {
    expect(read(railOf(running(['projects']), at('projectsNone')))).toEqual([
      'projects.title (here)',
      '—',
      'projects.overview.title',
      'projects.mine.title',
      'projects.none.title (current)',
      'projects.ideas.title',
      'search.title',
    ]);
  });

  test('chat alone: one door and its four places', () => {
    expect(read(railOf(running(['chat']), at('saved')))).toEqual([
      'rail.chat (here)',
      '—',
      'inbox.title',
      'search.title',
      'inbox.category.mentions',
      'saved.title (current)',
    ]);
  });

  test('projects alone on a core screen: its door and no place, as v0.14.0 drew it (D-438)', () => {
    expect(read(railOf(running(['projects']), at('settings')))).toEqual(['projects.title', '—']);
  });

  test('none: no door and no place', () => {
    expect(read(railOf(running([]), at('settings')))).toEqual(['—']);
  });
});
