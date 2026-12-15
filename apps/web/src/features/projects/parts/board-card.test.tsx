/**
 * A card of the Board as the approved Board design v1 draws it (D-394, D-418): its key and title, what it is in when spacious,
 * its badges, its foot of due day, estimate, sub-items, comments and assignee, the refusal said on it while it stands, its
 * three densities, its title changed in place, and its due day and assignee as buttons for whoever may change them.
 */
import { describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { BoardCard, renamed, type CardFacts } from './board-card';

installDom();

const ITEM: SnapshotItem = {
  id: '00000000-0000-7000-8000-000000000006',
  rank: 'V',
  number: 6,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: 'type-task',
  title: 'Raf montajı',
  state: 'open',
  statusId: 'status-to-do',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
};

const FACTS: CardFacts = {
  key: 'IZM-6',
  within: 'Hazırlık',
  subItems: null,
  sub: false,
  assignee: null,
};

const TODAY = '2026-12-01';

describe('a card of the Board', () => {
  test('shows its key and title; what it is in only when spacious; no foot facts it has none of', async () => {
    const plain = await renderApp(
      <BoardCard item={ITEM} facts={FACTS} today={TODAY} toolbar={null} />,
    );
    expect(plain.getByText('IZM-6')).toBeTruthy();
    expect(plain.getByText('Raf montajı')).toBeTruthy();
    expect(plain.queryByText('Hazırlık')).toBeNull();
    expect(plain.container.querySelector('[data-chip]')).toBeNull();
    expect(plain.container.querySelector('[data-card-due]')).toBeNull();
    plain.unmount();
    const spacious = await renderApp(
      <BoardCard item={ITEM} facts={FACTS} today={TODAY} toolbar={null} density="spacious" />,
    );
    expect(spacious.getByText('Hazırlık')).toBeTruthy();
  });

  test('each density has its own air and title lines: compact one line, comfortable two, spacious two larger', async () => {
    const titleOf = async (density: 'compact' | 'comfortable' | 'spacious'): Promise<string> => {
      const view = await renderApp(
        <BoardCard item={ITEM} facts={FACTS} today={TODAY} toolbar={null} density={density} />,
      );
      const card = view.container.firstElementChild as HTMLElement;
      expect(card.dataset['density']).toBe(density);
      const title = view.getByText('Raf montajı').className;
      view.unmount();
      return title;
    };
    expect(await titleOf('compact')).toContain('line-clamp-1');
    expect(await titleOf('comfortable')).toContain('line-clamp-2');
    const spacious = await titleOf('spacious');
    expect(spacious).toContain('line-clamp-2');
    expect(spacious).toContain('text-card-title-spacious');
  });

  test('a priority is a badge, a blocked item says so in a badge, sub-items done with a bar, comments and its assignee', async () => {
    const { getByText, container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'urgent', commentCount: 3 }}
        facts={{
          ...FACTS,
          subItems: { done: 1, total: 4 },
          assignee: { name: 'Ayşe Demir', username: 'ayse' },
        }}
        today={TODAY}
        toolbar={null}
        blockedCount={1}
        firstBlocker="IZM-2 Boya"
      />,
    );
    expect(getByText('Urgent')).toBeTruthy();
    const badges = container.querySelector('[data-card-badges]');
    expect(badges?.textContent).toContain('Urgent');
    expect(badges?.querySelector('[data-chip="blocked"]')).not.toBeNull();
    const progress = container.querySelector<HTMLElement>('[data-card-progress]');
    expect(progress?.getAttribute('title')).toBe('1 of 4 sub-items done');
    expect(progress?.textContent).toBe('1/4');
    expect(progress?.querySelector('[data-meter]')?.getAttribute('style')).toContain('25%');
    expect(getByText('3').closest('[title]')?.getAttribute('title')).toBe('3 comments');
    expect(container.querySelector('[aria-label="Ayşe Demir"]')).not.toBeNull();
  });

  test('all sub-items done fills the bar in green', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={{ ...FACTS, subItems: { done: 2, total: 2 } }}
        today={TODAY}
        toolbar={null}
      />,
    );
    expect(container.querySelector('[data-meter]')?.className).toContain('bg-pill-green-ink');
  });

  test('spacious draws no line for what it is in when it is in nothing', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={{ ...FACTS, within: null }}
        today={TODAY}
        toolbar={null}
        density="spacious"
      />,
    );
    expect(container.querySelector('[data-card-within]')).toBeNull();
  });

  test('compact keeps the priority and blocked as marks in the foot, no badge row', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'high' }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        density="compact"
        blockedCount={1}
      />,
    );
    expect(container.querySelector('[data-card-badges]')).toBeNull();
    const foot = container.querySelector('[data-card-foot]');
    expect(foot?.querySelector('[data-card-priority]')).not.toBeNull();
    // Blocked is its lock alone there, the words left to the card's sentence (Board design v1).
    expect(foot?.querySelector('[data-chip="blocked"]')?.textContent).toBe('');
    expect(foot?.textContent).toContain('High');
  });

  test('every priority but none is its badge, as the List draws it (D-418): medium and low too', async () => {
    const badgeOf = async (priority: SnapshotItem['priority']): Promise<string | null> => {
      const view = await renderApp(
        <BoardCard item={{ ...ITEM, priority }} facts={FACTS} today={TODAY} toolbar={null} />,
      );
      const words = view.container.querySelector('[data-card-badges]')?.textContent ?? null;
      view.unmount();
      return words;
    };
    expect(await badgeOf('medium')).toBe('Medium');
    expect(await badgeOf('low')).toBe('Low');
    expect(await badgeOf('high')).toBe('High');
    expect(await badgeOf('none')).toBeNull();
    // Compact keeps it a mark in the foot, its word the screen reader's.
    const compact = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'low' }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        density="compact"
      />,
    );
    expect(compact.container.querySelector('[data-card-priority]')?.textContent).toBe('Low');
    compact.unmount();
    // A view that hides the priority hides every level of it.
    const hidden = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'medium' }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        hiddenFields={new Set(['priority'])}
      />,
    );
    expect(hidden.container.querySelector('[data-card-badges]')).toBeNull();
  });

  test('its estimate is in its foot, said whole; none, zero or a hidden field draw nothing (D-418)', async () => {
    const view = await renderApp(
      <BoardCard
        item={{ ...ITEM, estimateMinutes: 90 }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
      />,
    );
    const estimate = view.container.querySelector<HTMLElement>(
      '[data-card-foot] [data-card-estimate]',
    );
    if (estimate === null) throw new Error('no estimate');
    expect(estimate.getAttribute('title')).toBe('Estimated at 1h 30m');
    // Seen short beside its clock, said as a sentence.
    expect(estimate.querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe('1h 30m');
    expect(within(estimate).getByText('Estimated at 1h 30m')).toBeTruthy();
    view.unmount();
    for (const [estimateMinutes, hiddenFields] of [
      [null, new Set<string>()],
      [0, new Set<string>()],
      [120, new Set(['estimate'])],
    ] as const) {
      const none = await renderApp(
        <BoardCard
          item={{ ...ITEM, estimateMinutes }}
          facts={FACTS}
          today={TODAY}
          toolbar={null}
          hiddenFields={hiddenFields}
        />,
      );
      expect(none.container.querySelector('[data-card-estimate]')).toBeNull();
      none.unmount();
    }
  });

  test('its due day: late a red badge with the days late, today amber, within three days its weekday, later its day', async () => {
    const dueOf = async (dueOn: string): Promise<HTMLElement> => {
      const view = await renderApp(
        <BoardCard item={{ ...ITEM, dueOn }} facts={FACTS} today={TODAY} toolbar={null} />,
      );
      const chip = view.container.querySelector<HTMLElement>('[data-card-due]');
      if (chip === null) throw new Error('no due chip');
      const copy = chip.cloneNode(true) as HTMLElement;
      view.unmount();
      return copy;
    };
    const late = await dueOf('2026-11-25');
    expect(late.dataset['cardDue']).toBe('late');
    expect(late.className).toContain('text-pill-red-ink');
    expect(late.textContent).toBe('Nov 25');
    const today = await dueOf(TODAY);
    expect(today.dataset['cardDue']).toBe('today');
    expect(today.className).toContain('text-pill-amber-ink');
    expect(today.textContent).toBe('Today');
    const soon = await dueOf('2026-12-03');
    expect(soon.dataset['cardDue']).toBe('soon');
    expect(soon.textContent).toBe('Thu 3');
    const later = await dueOf('2026-12-09');
    expect(later.dataset['cardDue']).toBe('later');
    expect(later.textContent).toBe('Dec 9');
    expect(later.className).not.toContain('text-pill-red-ink');
  });

  test('a finished item’s past day is not late', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, dueOn: '2026-11-25', state: 'done' }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
      />,
    );
    expect(container.querySelector<HTMLElement>('[data-card-due]')?.dataset['cardDue']).toBe(
      'later',
    );
  });

  test('for whoever may change them, its due day and its face are buttons the pickers open from', async () => {
    const asked: string[] = [];
    const { getByRole } = await renderApp(
      <BoardCard
        item={{ ...ITEM, dueOn: '2026-11-25' }}
        facts={{ ...FACTS, assignee: { name: 'Ayşe Demir', username: 'ayse' } }}
        today={TODAY}
        toolbar={null}
        pickDue={(trigger) => {
          asked.push('due');
          return trigger;
        }}
        pickAssignee={(trigger) => {
          asked.push('assignee');
          return trigger;
        }}
      />,
    );
    expect(asked).toEqual(['due', 'assignee']);
    expect(getByRole('button', { name: 'Due date: Nov 25, 6 days late' })).toBeTruthy();
    const face = getByRole('button', { name: 'Assignee: Ayşe Demir' });
    // Its initials are drawn beside it, under it: the button holds no words, so what is read and what is seen never disagree
    // (axe's label-content-name-mismatch).
    expect(face.textContent).toBe('');
  });

  test('compact keeps its foot one line wherever it stands, so every compact card is one height', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'urgent', dueOn: '2026-11-25', commentCount: 4 }}
        facts={{ ...FACTS, subItems: { done: 1, total: 3 } }}
        today={TODAY}
        toolbar={null}
        density="compact"
        blockedCount={2}
        blocksCount={1}
      />,
    );
    const facts = container.querySelector('[data-card-foot] > [data-card-facts]');
    expect(facts?.className).toContain('whitespace-nowrap');
    expect(facts?.className).not.toContain('flex-wrap');
  });

  test('says what blocks it and what it holds back: chips for the eye, one sentence each for a screen reader', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        blockedCount={3}
        firstBlocker="IZM-2 Boya"
        blocksCount={2}
      />,
    );
    expect(container.querySelector('[data-chip="blocked"]')?.textContent).toBe('Blocked3');
    expect(container.querySelector('[data-chip="blocks"]')?.textContent).toBe('Blocks2');
    expect(container.textContent).toContain('Blocked by IZM-2 Boya and 2 more');
    expect(container.textContent).toContain('Blocks 2 open items');
  });

  test('a refusal is said under the title; red when refused, amber when only warned', async () => {
    const refused = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        note={{ words: 'Not moved: it is blocked', refused: true }}
      />,
    );
    const refusedLine = refused.getByText('Not moved: it is blocked');
    expect(refusedLine.className).toContain('text-pill-red-ink');
    expect(refusedLine.getAttribute('title')).toBe('Not moved: it is blocked');
    refused.unmount();

    const warned = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        note={{ words: 'Finished anyway', refused: false }}
      />,
    );
    expect(warned.getByText('Finished anyway').className).toContain('text-pill-amber-ink');
  });

  test('in a windowed column a refusal takes the foot’s facts’ place, so the card keeps its row’s height', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, dueOn: '2026-11-25', commentCount: 2 }}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        fixed
        note={{ words: 'Not moved: it is blocked', refused: true }}
      />,
    );
    const facts = container.querySelector('[data-card-foot] > [data-card-facts]');
    expect(facts?.textContent).toBe('Not moved: it is blocked');
    expect(container.querySelector('[data-card-due]')).toBeNull();
  });

  test('a refused finish over open blockers has a line of its own with its actions, under the card’s foot', async () => {
    const { container, getByRole } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        density="spacious"
        note={{ words: 'It has open blockers', more: 'Finish them first', refused: true }}
        refusalActions={<button type="button">Finish anyway</button>}
      />,
    );
    const line = container.querySelector<HTMLElement>(`[data-refusal-line="${ITEM.id}"]`);
    if (line === null) throw new Error('no refusal line');
    expect(within(line).getByText('It has open blockers').getAttribute('title')).toBe(
      'It has open blockers',
    );
    expect(within(line).getByText('Finish them first')).toBeTruthy();
    expect(within(line).getByRole('button', { name: 'Finish anyway' })).toBe(
      getByRole('button', { name: 'Finish anyway' }),
    );
    // The card's own line under the title is then the stage it is in, not the refusal said twice.
    expect(container.textContent.match(/It has open blockers/g)).toHaveLength(1);
    expect(container.textContent).toContain('Hazırlık');
  });

  test('a refusal with no actions to show says nothing in a line of its own', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        refusalActions={<button type="button">Finish anyway</button>}
      />,
    );
    expect(container.querySelector('[data-refusal-line]')).toBeNull();
  });

  test('in a windowed column its foot stays one line, its chips giving way, so a full card keeps the row’s height; elsewhere it wraps', async () => {
    const full = { ...ITEM, priority: 'urgent' as const, dueOn: '2026-11-20', commentCount: 12 };
    const facts = {
      ...FACTS,
      subItems: { done: 3, total: 7 },
      assignee: { name: 'Ayşe Yılmaz', username: 'ayse' },
    };
    const footOf = (container: HTMLElement): HTMLElement => {
      const foot = container.querySelector<HTMLElement>('[data-card-foot] > [data-card-facts]');
      if (foot === null) throw new Error('no foot');
      return foot;
    };
    const windowed = await renderApp(
      <BoardCard item={full} facts={facts} today={TODAY} toolbar={null} fixed blocksCount={3} />,
    );
    const foot = footOf(windowed.container);
    expect(foot.className).not.toContain('flex-wrap');
    expect(foot.className).toContain('overflow-hidden');
    expect(foot.className).toContain('whitespace-nowrap');
    expect(foot.className).toContain('*:shrink-0');
    // The face is never the one cut.
    expect(windowed.container.querySelector('[data-card-foot] > .shrink-0')).not.toBeNull();
    windowed.unmount();
    const listed = await renderApp(
      <BoardCard item={full} facts={facts} today={TODAY} toolbar={null} blocksCount={3} />,
    );
    expect(footOf(listed.container).className).toContain('flex-wrap');
  });

  test('its title changed in place: Enter keeps the words, Turkish ones too; Escape puts it back', async () => {
    const done: (string | null)[] = [];
    const view = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        rename={(title) => {
          done.push(title);
        }}
      />,
    );
    const field = view.getByRole('textbox', { name: 'Title of IZM-6' });
    expect((field as HTMLTextAreaElement).value).toBe('Raf montajı');
    fireEvent.input(field, { target: { value: 'Iğdır şubesi rafları' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(done).toEqual(['Iğdır şubesi rafları']);
    // Answered once: the blur as the field leaves says nothing more.
    fireEvent.blur(field);
    expect(done).toEqual(['Iğdır şubesi rafları']);
    view.unmount();
    const again = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        rename={(title) => {
          done.push(title);
        }}
      />,
    );
    const next = again.getByRole('textbox', { name: 'Title of IZM-6' });
    fireEvent.input(next, { target: { value: 'Başka' } });
    fireEvent.keyDown(next, { key: 'Escape' });
    fireEvent.blur(next);
    expect(done).toEqual(['Iğdır şubesi rafları', null]);
  });

  test('a press or a click in the title’s field is the field’s, never the card’s', async () => {
    const reached: string[] = [];
    const view = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        rename={() => undefined}
        onPointerDown={() => reached.push('press')}
        onClick={() => reached.push('click')}
      />,
    );
    const field = view.getByRole('textbox', { name: 'Title of IZM-6' });
    fireEvent.pointerDown(field);
    fireEvent.click(field);
    expect(reached).toEqual([]);
  });

  test('a title field taken off the page unanswered (its row scrolled out of a window) is no change, said once', async () => {
    const done: (string | null)[] = [];
    const view = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        toolbar={null}
        rename={(title) => {
          done.push(title);
        }}
      />,
    );
    fireEvent.input(view.getByRole('textbox', { name: 'Title of IZM-6' }), {
      target: { value: 'Yarım kalan' },
    });
    view.unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toEqual([null]);
  });

  test('a title left blank or unchanged is no change; a pasted line break is a space', () => {
    expect(renamed('   ', 'Raf montajı')).toBeNull();
    expect(renamed(' Raf montajı ', 'Raf montajı')).toBeNull();
    expect(renamed('Raf\n  montajı — İzmir', 'Raf montajı')).toBe('Raf montajı — İzmir');
  });
});
