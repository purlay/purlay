/**
 * The shortcut reference: what it lists, in which words for which platform, and what it
 * does not promise.
 */
import { describe, expect, test } from 'bun:test';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { en } from '../../i18n/catalogue/en';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import type { RouteName } from '../../router/routes';
import { isMacPlatform, keyLabels } from './platform';
import { ShortcutsDialog } from './shortcuts-dialog';

installDom();

/** The caps a person sees: each key's own `<kbd>`, not the one a chord wraps them in. */
const capsIn = (element: Element | null | undefined): readonly (string | null)[] =>
  [...(element?.querySelectorAll('kbd') ?? [])]
    .filter((key) => key.querySelector('kbd') === null)
    .map((key) => key.textContent);

const open = async (
  mac: boolean,
  locale: 'en' | 'tr' = 'en',
  onOpenChange: (open: boolean) => void = () => undefined,
): ReturnType<typeof renderApp> =>
  await renderApp(
    <ShortcutsDialog open mac={mac} modules={['chat']} onOpenChange={onOpenChange} />,
    { locale },
  );

describe('the reference', () => {
  test('is a dialog with a name and a description, in three groups', async () => {
    const view = await open(true);
    const dialog = view.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog.getAttribute('aria-describedby')).not.toBeNull();
    expect(view.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Navigation',
      'Messages',
      'Composer',
    ]);
    await expectNoAxeViolations(dialog);
  });

  test('lists the shortcuts that exist, and not the ones that do not', async () => {
    const view = await open(true);
    const text = view.getByRole('dialog').textContent;
    for (const sentence of [
      'Open the command palette',
      'Show this list',
      'Close the topmost thing',
      'Previous or next unread channel',
      'Move between messages',
      'Open the focused thread in the panel',
      'Reply to the focused message',
      'Resolve or reopen the focused thread',
      'Send the message',
      'Add a line to the message',
      'Send from inside a code block',
      'Edit your own message',
      'Start or end Deep Work',
      'Strikethrough',
      'Inline code',
      'Code block',
      'Bulleted list',
      'Numbered list',
      'Quote',
      'Edit your last message, in an empty box',
    ]) {
      expect(text).toContain(sentence);
    }
  });

  test.each([
    // A Mac's modifiers in the order its menu bar prints them (⌃ ⌥ ⇧ ⌘), whatever order they were written in.
    ['a Mac', true, ['⌥', '⇧', '⌘', 'C']],
    ['everyone else', false, ['Ctrl', 'Alt', 'Shift', 'C']],
  ] as const)('gives the code block its chord, spelled for %s', async (_who, mac, keys) => {
    const view = await open(mac);
    const row = view.getByText('Code block').closest('li');
    expect(capsIn(row)).toEqual([...keys]);
    // One chord: the caps are held together, so a screen reader reads them as one shortcut.
    expect(row?.querySelectorAll(':scope > span > kbd').length).toBe(1);
  });

  test('spells the modifiers for a Mac', async () => {
    const view = await open(true);
    const keys = capsIn(view.getByRole('dialog'));
    expect(keys).toContain('⌘');
    expect(keys).toContain('⇧');
    expect(keys).toContain('⌥');
    expect(keys).toContain('↵');
    expect(keys).not.toContain('Ctrl');
  });

  test('and for everything else', async () => {
    const view = await open(false);
    const keys = capsIn(view.getByRole('dialog'));
    expect(keys).toContain('Ctrl');
    expect(keys).toContain('Shift');
    expect(keys).toContain('Alt');
    expect(keys).toContain('Enter');
    expect(keys).not.toContain('⌘');
  });

  test('shows alternatives with a word between them', async () => {
    const view = await open(false);
    const row = view.getByText('Move between messages').closest('li');
    expect(row?.textContent).toContain('or');
    expect(capsIn(row)).toEqual(['↑', '↓']);
  });

  test("closes with the button, and says so in the interface's language", async () => {
    const calls: boolean[] = [];
    const view = await open(false, 'tr', (next) => calls.push(next));
    expect(view.getByRole('dialog', { name: 'Klavye kısayolları' })).toBeDefined();
    expect(view.getByText('Komut paletini aç')).toBeDefined();
    expect(view.getAllByText('ya da').length).toBeGreaterThan(0);
    await person().click(view.getByRole('button', { name: 'Kapat' }));
    expect(calls).toEqual([false]);
  });
});

describe('the platform', () => {
  test.each([
    [{ platform: 'MacIntel' }, true],
    [{ platform: 'iPhone' }, true],
    [{ platform: 'Win32' }, false],
    [{ platform: 'Linux x86_64' }, false],
    [{ userAgentData: { platform: 'macOS' }, platform: 'Win32' }, true],
    [{ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }, false],
    [{ userAgentData: {} }, false],
    [{}, false],
  ])('%j is a Mac: %p', (source, mac) => {
    expect(isMacPlatform(source)).toBe(mac);
  });

  test('prints each key by the name it has on its own keyboard', () => {
    expect(keyLabels(true)).toEqual({ mod: '⌘', shift: '⇧', alt: '⌥', enter: '↵', escape: 'Esc' });
    expect(keyLabels(false)).toEqual({
      mod: 'Ctrl',
      shift: 'Shift',
      alt: 'Alt',
      enter: 'Enter',
      escape: 'Esc',
    });
  });

  test('lists only the core’s keys on a server that runs no chat', async () => {
    const { getByRole, queryByText } = await renderApp(
      <ShortcutsDialog open mac={false} modules={[]} onOpenChange={() => undefined} />,
    );
    expect(getByRole('dialog')).toBeDefined();
    // The palette, the reference and the settings are the core's; the channels, the messages and the composer are chat's.
    expect(queryByText(en['shortcuts.palette'])).not.toBeNull();
    expect(queryByText(en['shortcuts.channels'])).toBeNull();
    expect(queryByText(en['shortcuts.readAll'])).toBeNull();
    expect(queryByText(en['shortcuts.group.composer'])).toBeNull();
    expect(queryByText(en['shortcuts.group.messages'])).toBeNull();
  });

  test('lists the keys of a project’s List, Board and panel where the server runs projects', async () => {
    const { getByRole } = await renderApp(
      <ShortcutsDialog open mac={false} modules={['projects']} onOpenChange={() => undefined} />,
    );
    const rowsOf = (
      name:
        | 'shortcuts.group.projects'
        | 'shortcuts.group.projectItems'
        | 'shortcuts.group.projectIdeas',
    ): unknown[] =>
      [...getByRole('region', { name: en[name] }).querySelectorAll('li')].map((row) => [
        row.querySelector('[data-shortcut-label]')?.textContent,
        capsIn(row),
      ]);
    expect(rowsOf('shortcuts.group.projects')).toEqual([
      [en['shortcuts.projects.walk'], ['↑', '↓']],
      [en['shortcuts.projects.branch'], ['←', '→']],
      [en['shortcuts.projects.cells'], ['→', '←', 'Home', 'End']],
      [en['shortcuts.projects.jump'], ['Ctrl', 'Home', 'Ctrl', 'End']],
      [en['shortcuts.projects.open'], ['Enter', 'F2']],
      [en['shortcuts.projects.choose'], ['Space']],
      [en['shortcuts.projects.range'], ['Shift', 'Space', 'Shift', '↑', 'Shift', '↓']],
      [en['shortcuts.projects.all'], ['Ctrl', 'A']],
      [en['shortcuts.projects.step'], ['J', 'K']],
      [en['shortcuts.projects.sort'], ['Enter', 'Space']],
      [en['shortcuts.projects.sortAdd'], ['Shift', 'Enter', 'Shift', 'Space']],
      [en['shortcuts.projects.columnMenu'], ['Shift', 'F10', 'Alt', '↓']],
      [en['shortcuts.projects.columnWidth'], ['←', '→', 'Shift', '←', 'Shift', '→']],
      [en['shortcuts.projects.close'], ['Esc']],
    ]);
    expect(rowsOf('shortcuts.group.projectItems')).toEqual([
      [en['shortcuts.projects.status'], ['1…9']],
      [en['shortcuts.projects.assignMe'], ['I']],
      [en['shortcuts.projects.due'], ['D']],
      // An item's fields (D-531).
      [en['shortcuts.projects.setStatus'], ['W']],
      [en['shortcuts.projects.setPriority'], ['P']],
      [en['shortcuts.projects.setAssignee'], ['A']],
      [en['shortcuts.projects.setLabels'], ['L']],
      [en['shortcuts.projects.setEstimate'], ['G']],
      [en['shortcuts.projects.newItem'], ['C']],
      [en['shortcuts.projects.undo'], ['Ctrl', 'Z']],
      [en['shortcuts.projects.reorder'], ['Alt', '↑', 'Alt', '↓']],
      [en['shortcuts.projects.carry'], ['M']],
      [en['shortcuts.projects.moveTo'], ['M']],
    ]);
    expect(rowsOf('shortcuts.group.projectIdeas')).toEqual([
      // Fikirler's own (D-452).
      [en['shortcuts.projects.newIdea'], ['C']],
      [en['shortcuts.projects.score'], ['1…9']],
      [en['shortcuts.projects.decide'], ['Y', 'S', 'H']],
      // The review session's card (D-452).
      [en['shortcuts.projects.reviewScore'], ['1…9']],
      [en['shortcuts.projects.reviewDecide'], ['Y', 'S', 'H']],
      [en['shortcuts.projects.reviewSave'], ['Enter']],
      [en['shortcuts.projects.reviewSkip'], ['J', '→']],
      [en['shortcuts.projects.reviewBack'], ['K', '←']],
      [en['shortcuts.projects.reviewEnd'], ['Esc']],
      // A chat message's open menu: Turn into idea (D-460).
      [en['shortcuts.projects.messageIdea'], ['F']],
    ]);
    // The keys silent in My work say where they work; Space, that it works there and on the Board too.
    const scopeOf = (label: string): string | null | undefined =>
      [...document.querySelectorAll('li')]
        .find((row) => row.querySelector('[data-shortcut-label]')?.textContent === label)
        ?.querySelector('.text-caption')?.textContent;
    for (const key of ['status', 'assignMe', 'due', 'setStatus', 'setLabels'] as const)
      expect(scopeOf(en[`shortcuts.projects.${key}`])).toBe('On a project’s screens');
    expect(scopeOf(en['shortcuts.projects.choose'])).toBe(
      'In the List, on the Board and in My work',
    );
  });

  test('a chord within a row’s words is spelled as its caps are', async () => {
    const words = async (mac: boolean): Promise<string> => {
      const view = await renderApp(
        <ShortcutsDialog open mac={mac} modules={['chat']} onOpenChange={() => undefined} />,
      );
      const said = view.getByRole('dialog').textContent;
      view.unmount();
      return said;
    };
    expect(await words(true)).toContain('on a List column head, ⌥↓ opens its menu');
    expect(await words(false)).toContain('on a List column head, Alt+↓ opens its menu');
  });

  test('on a Mac the jumps to a List’s ends list ⌘↑ ⌘↓ beside ⌘Home ⌘End (D-446)', async () => {
    const { getByRole } = await renderApp(
      <ShortcutsDialog open mac modules={['projects']} onOpenChange={() => undefined} />,
    );
    const group = getByRole('region', { name: en['shortcuts.group.projects'] });
    const jump = [...group.querySelectorAll('li')].find(
      (row) =>
        row.querySelector('[data-shortcut-label]')?.textContent === en['shortcuts.projects.jump'],
    );
    expect(capsIn(jump)).toEqual(['⌘', 'Home', '⌘', 'End', '⌘', '↑', '⌘', '↓']);
  });

  test('Alt+↑ / Alt+↓ say where each does what, a List row’s and chat’s (addendum A5)', async () => {
    const { getByText } = await renderApp(
      <ShortcutsDialog
        open
        mac={false}
        modules={['chat', 'projects']}
        onOpenChange={() => undefined}
      />,
    );
    expect(getByText(en['shortcuts.projects.reorderScope'])).toBeDefined();
    expect(getByText(en['shortcuts.channelsScope'])).toBeDefined();
  });
});

describe('where it is opened', () => {
  const WALK = en['shortcuts.group.projects'];
  const CHANGE = en['shortcuts.group.projectItems'];
  const IDEAS = en['shortcuts.group.projectIdeas'];
  const groupsAt = async (
    here?: RouteName,
  ): Promise<{
    readonly groups: readonly (string | null)[];
    readonly projects: readonly (string | null | undefined)[];
  }> => {
    const view = await renderApp(
      <ShortcutsDialog
        open
        mac={false}
        modules={['chat', 'projects']}
        onOpenChange={() => undefined}
        {...(here === undefined ? {} : { here })}
      />,
    );
    const groups = view.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    const projects = [
      ...view
        .getAllByRole('region', { name: /^Projects: / })
        .flatMap((region) => [...region.querySelectorAll('li')]),
    ].map((row) => row.querySelector('[data-shortcut-label]')?.textContent);
    view.unmount();
    return { groups, projects };
  };

  test('in Fikirler, after Navigation, Projects leads, and Fikirler’s own keys lead Projects', async () => {
    const { groups, projects } = await groupsAt('projectsIdeas');
    expect(groups).toEqual(['Navigation', IDEAS, WALK, CHANGE, 'Messages', 'Composer']);
    expect(projects.slice(0, 3)).toEqual([
      en['shortcuts.projects.newIdea'],
      en['shortcuts.projects.score'],
      en['shortcuts.projects.decide'],
    ]);
  });

  test('on a project, Projects leads in its own order; in chat, and with no place, the order is as it was', async () => {
    const onProject = await groupsAt('project');
    expect(onProject.groups).toEqual(['Navigation', WALK, CHANGE, IDEAS, 'Messages', 'Composer']);
    expect(onProject.projects[0]).toBe(en['shortcuts.projects.walk']);
    for (const here of ['channel', 'settingsHome', undefined] as const) {
      const { groups, projects } = await groupsAt(here);
      expect(groups).toEqual(['Navigation', 'Messages', 'Composer', WALK, CHANGE, IDEAS]);
      expect(projects[0]).toBe(en['shortcuts.projects.walk']);
    }
  });
});
