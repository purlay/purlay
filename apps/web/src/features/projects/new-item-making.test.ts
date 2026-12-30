/**
 * Every order of what may happen between Create and the next opening (#2483, D-520): an answer comes, is lost with the item made
 * or without, or the id turns out to be in the trash, while the person types on, empties, clears, closes or opens the window
 * elsewhere. Whatever the order, pressing Create on what is there until nothing is left makes each item written once.
 */
import { describe, expect, test } from 'bun:test';
import type { WorkItem } from '@purlay/types';
import { template } from './testing/item-templates-server';
import { OTHER_PROJECT_ID, PROJECT_ID, item, recordOf } from './testing/project-world';
import { EMPTY, openingOf, type Draft } from './new-item-draft';
import {
  cleared,
  closed,
  made,
  pressed,
  refused,
  renamed,
  written,
  type SentItem,
} from './new-item-making';

const TITLE = 'Boya';
const BODY = 'İki kat';
const NEXT = 'Fırça';
const TEMPLATE = template(1, 'Sürüm', [{ title: 'Sürüm çıkar', body: 'Adımlar' }]);

/** New item without its screen: one window or its draft, and a server that holds what it made by its id. */
class Desk {
  /** What stands in the window, or was kept of it. */
  held: Draft | undefined;
  readonly items = new Map<string, WorkItem>();
  readonly trash = new Set<string>();
  private open = false;
  private ids = 0;

  private readonly freeId = (): string => {
    this.ids += 1;
    return `id-${String(this.ids)}`;
  };
  now(): Draft {
    if (this.held === undefined) throw new Error('no window');
    return this.held;
  }
  opens(projectId = PROJECT_ID): void {
    this.held = openingOf(this.held, { projectId, typeId: undefined, assigneeId: undefined });
    this.open = true;
  }
  write(words: Partial<Pick<Draft, 'title' | 'body' | 'template'>>): void {
    this.held = { ...this.now(), ...words };
  }
  clears(): void {
    this.held = cleared(this.now());
  }
  closes(): void {
    this.held = closed(this.now()) ?? undefined;
    this.open = false;
  }
  private change(by: (held: Draft) => Draft): void {
    if (this.held === undefined) return;
    this.held = this.open ? by(this.held) : (closed(by(this.held)) ?? undefined);
  }
  /** Create; what comes back is how its answer is let come. */
  press(): { readonly comes: () => void; readonly isLost: (made: boolean) => void } {
    const { title, body, projectId, template: from } = this.now();
    const sent: SentItem = { ...this.now(), title, body, projectId, parentId: null };
    const press = pressed(this.now(), sent, from?.id ?? null, this.freeId());
    this.held = press.held;
    let { id } = press.making;
    const serve = (): WorkItem => {
      if (this.trash.has(id)) {
        const [taken, free] = [id, this.freeId()];
        id = free;
        this.change((held) => renamed(held, taken, free));
      }
      const there = this.items.get(id) ?? recordOf(item(60, { title, projectId } as never));
      const whole = { ...there, body: this.items.has(id) ? there.body : body };
      this.items.set(id, whole);
      return whole;
    };
    return {
      comes: (): void => {
        const answer = serve();
        const free = this.freeId();
        this.change((held) => made(held, id, answer, free));
      },
      isLost: (isMade): void => {
        if (isMade) serve();
        this.change((held) => refused(held, id));
      },
    };
  }
  /** Goes on until New item opens empty; more than a few openings would be a word that never goes. */
  finish(): readonly string[] {
    if (this.open) this.closes();
    for (let opening = 0; this.held !== undefined && opening < 5; opening += 1) {
      this.opens();
      this.press().comes();
      this.closes();
    }
    expect(this.held).toBeUndefined();
    return [...this.items]
      .filter(([id]) => !this.trash.has(id))
      .map(([, each]) => (each.body === '' ? each.title : `${each.title}: ${each.body}`))
      .toSorted();
  }
}

const answers: Record<string, (press: ReturnType<Desk['press']>) => void> = {
  'the answer comes': (press) => {
    press.comes();
  },
  'the answer is lost, the item made': (press) => {
    press.isLost(true);
  },
  'the request is lost': (press) => {
    press.isLost(false);
  },
};

const WHOLE = `${TITLE}: ${BODY}`;
const doings: Record<
  string,
  { readonly does: (desk: Desk) => void; readonly makes: readonly string[] }
> = {
  'nothing is done': { does: () => undefined, makes: [WHOLE] },
  'another title is typed': {
    does: (desk) => {
      desk.write({ title: NEXT });
    },
    makes: [WHOLE, NEXT],
  },
  'the same title is typed': {
    does: (desk) => {
      desk.write({ title: TITLE });
    },
    makes: [TITLE, WHOLE],
  },
  'a title is typed and taken out': {
    does: (desk) => {
      desk.write({ title: NEXT });
      desk.write({ title: '' });
    },
    makes: [WHOLE],
  },
  'Clear is pressed': {
    does: (desk) => {
      desk.clears();
    },
    makes: [WHOLE],
  },
  'the window is closed': {
    does: (desk) => {
      desk.closes();
    },
    makes: [WHOLE],
  },
  'another title is typed and the window closed': {
    does: (desk) => {
      desk.write({ title: NEXT });
      desk.closes();
    },
    makes: [WHOLE, NEXT],
  },
  'the same title is typed, the window closed and opened': {
    does: (desk) => {
      desk.write({ title: TITLE });
      desk.closes();
      desk.opens();
    },
    makes: [TITLE, WHOLE],
  },
  'it is closed and opened': {
    does: (desk) => {
      desk.closes();
      desk.opens();
      expect(desk.now().title).toBe(TITLE);
    },
    makes: [WHOLE],
  },
  'it is closed and opened in another project': {
    does: (desk) => {
      desk.closes();
      desk.opens(OTHER_PROJECT_ID);
      expect(desk.now()).toMatchObject({ title: TITLE, projectId: OTHER_PROJECT_ID });
    },
    makes: [WHOLE],
  },
  'another title is typed, it is closed and opened in another project': {
    does: (desk) => {
      desk.write({ title: NEXT });
      desk.closes();
      desk.opens(OTHER_PROJECT_ID);
    },
    makes: [WHOLE, NEXT],
  },
};

describe('one item each and no word lost, where', () => {
  for (const [doing, { does, makes }] of Object.entries(doings))
    for (const [answer, answered] of Object.entries(answers))
      test(`${doing} and ${answer}`, () => {
        const desk = new Desk();
        desk.opens();
        desk.write({ title: TITLE, body: BODY });
        const press = desk.press();
        expect(desk.now().title).toBe('');
        does(desk);
        answered(press);
        expect(desk.finish()).toEqual(makes.toSorted());
      });

  for (const [doing, { does, makes }] of Object.entries(doings))
    test(`${doing} and the id is taken by one in the trash`, () => {
      const desk = new Desk();
      desk.opens();
      desk.write({ title: TITLE, body: BODY });
      desk.press().isLost(true);
      desk.trash.add('id-1');
      const press = desk.press();
      does(desk);
      press.comes();
      expect(desk.finish()).toEqual(makes.toSorted());
    });
});

describe('the words changed after a lost answer', () => {
  for (const isMade of [true, false])
    test(`are the same item’s where it was ${isMade ? 'made: what is new stays, for another' : 'never made'}`, () => {
      const desk = new Desk();
      desk.opens();
      desk.write({ title: TITLE });
      desk.press().isLost(isMade);
      desk.write({ title: `${TITLE} 2` });
      const again = desk.press();
      desk.write({ title: NEXT });
      again.comes();
      expect(desk.now().title).toBe(NEXT);
      expect(desk.finish()).toEqual(
        (isMade ? [TITLE, `${TITLE} 2`, NEXT] : [`${TITLE} 2`, NEXT]).toSorted(),
      );
    });

  test('and taken out, the window closed: the next one is another item, and nothing is said to be back', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ title: TITLE });
    desk.press().isLost(true);
    desk.write({ title: ' ' });
    desk.closes();
    expect(desk.held).toBeUndefined();
    desk.opens();
    desk.write({ title: NEXT });
    desk.press().comes();
    expect(desk.finish()).toEqual([TITLE, NEXT].toSorted());
  });

  test('and its title taken out, the description stays a draft of another item', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ title: TITLE, body: BODY });
    desk.press().isLost(true);
    desk.write({ title: '', body: 'Tek kat' });
    desk.closes();
    desk.opens();
    expect(desk.now()).toMatchObject({ title: '', body: 'Tek kat', course: { at: 'idle' } });
    desk.write({ title: NEXT });
    desk.press().comes();
    expect(desk.finish()).toEqual([WHOLE, `${NEXT}: Tek kat`].toSorted());
  });

  for (const [where, reopened] of [
    ['closed', false],
    ['closed and opened', true],
  ] as const)
    test(`and sent again, the window ${where} before the answer: they stay, for another item`, () => {
      const desk = new Desk();
      desk.opens();
      desk.write({ title: TITLE });
      desk.press().isLost(true);
      desk.write({ title: `${TITLE} 2` });
      const again = desk.press();
      desk.closes();
      if (reopened) desk.opens();
      again.comes();
      expect(desk.now()).toMatchObject({ title: `${TITLE} 2`, course: { at: 'idle' } });
      expect(desk.finish()).toEqual([TITLE, `${TITLE} 2`]);
    });

  test('and cleared: the next one is another item', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ title: TITLE });
    desk.press().isLost(true);
    desk.clears();
    expect(desk.now().title).toBe('');
    desk.write({ title: NEXT });
    desk.press().comes();
    expect(desk.finish()).toEqual([TITLE, NEXT].toSorted());
  });
});

test('two that were lost while the next was typed come back in the order they were asked for', () => {
  const desk = new Desk();
  desk.opens();
  for (const title of ['Bir', 'İki']) {
    if (desk.now().title === '') desk.write({ title });
    const press = desk.press();
    desk.write({ title: title === 'Bir' ? 'İki' : 'Üç' });
    press.isLost(true);
  }
  desk.press().comes();
  expect(desk.now().title).toBe('Bir');
  expect(desk.finish()).toEqual(['Bir', 'İki', 'Üç'].toSorted());
});

test('one that waits behind another goes when its answer comes after all', () => {
  const desk = new Desk();
  desk.opens();
  desk.write({ title: TITLE });
  const first = desk.press();
  desk.write({ title: NEXT });
  desk.closes();
  desk.opens();
  const second = desk.press();
  first.comes();
  second.comes();
  expect(desk.finish()).toEqual([TITLE, NEXT].toSorted());
});

describe('from a template', () => {
  test('sent as it stands and lost, it is there again and made once; the next one stands with the template’s words', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ template: TEMPLATE, title: 'Sürüm çıkar', body: 'Adımlar' });
    desk.press().isLost(true);
    desk.closes();
    desk.opens();
    expect(desk.now().title).toBe('Sürüm çıkar');
    desk.press().comes();
    expect(desk.now()).toMatchObject({ title: 'Sürüm çıkar', body: 'Adımlar' });
    expect(written(desk.now())).toBe(false);
    expect(desk.finish()).toEqual(['Sürüm çıkar: Adımlar']);
  });

  test('its title changed, lost and put back as the template has it: nothing of the person’s is left to keep', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ template: TEMPLATE, title: 'Sürüm 2', body: 'Adımlar' });
    desk.press().isLost(false);
    desk.write({ title: 'Sürüm çıkar' });
    desk.closes();
    expect(desk.held).toBeUndefined();
  });

  test('its words sent and made are gone from a window opened in another project meanwhile', () => {
    const desk = new Desk();
    desk.opens();
    desk.write({ template: TEMPLATE, title: 'Sürüm 2', body: 'Adımlar' });
    const press = desk.press();
    desk.closes();
    desk.opens(OTHER_PROJECT_ID);
    press.comes();
    expect(desk.now()).toMatchObject({ title: '', body: '', template: null });
    expect({ ...EMPTY.course }).toEqual(desk.now().course);
  });
});
