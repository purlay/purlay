/**
 * Turning an idea into work (spec §2 Dönüştür, §3 flow 4, §6): the panel offers it on a Do with no work to an owner or an admin,
 * the dialog's shape step (one item or an epic with named sub-items, the project and its open status), the problems it stops
 * on with the focus on the field, the preview, the create with the toast and the focus back on the panel, a refusal a try again
 * keeps the same convert for, and the reasons it says when the idea cannot become work, an address included.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type {
  ConvertedIdea,
  ConvertIdeaRequest,
  Idea,
  ProjectDetail,
  ReferencedItem,
} from '@purlay/types';
import { IDEA_CONVERT_CHILDREN_MAX, IDEA_TITLE_MAX } from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { personLeft } from '../../../lib/page-person';
import { openIdeas, panelOf, press } from '../testing/idea-screen-world';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import {
  clearToasts,
  DONE,
  id,
  item,
  must,
  PROJECT,
  PROJECT_ID,
  recordOf,
  ROW,
  settle,
  TASK,
  TODO,
} from '../testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
  personLeft();
});

const EPIC = id(903);
/** The test project with an epic type: an epic is offered in it. */
const WITH_EPIC: ProjectDetail = {
  ...PROJECT,
  types: [
    { id: EPIC, name: 'Epic', position: 0, glyph: 'epic', contains: true },
    { id: TASK, name: 'Task', position: 1, glyph: 'task', contains: false },
  ],
};

const click = async (element: Element): Promise<void> => {
  fireEvent.click(element);
  await settle();
};

const dialog = (): HTMLElement =>
  must(
    within(document.body)
      .queryAllByRole('dialog')
      .find((each) => each.getAttribute('data-idea-panel') === null),
  );

const inDialog = (name: string | RegExp): HTMLElement =>
  within(dialog()).getByRole('button', { name });

const toastText = (): string =>
  [...document.querySelectorAll('[aria-live="polite"] > div')]
    .map((toast) => toast.textContent)
    .join('|');

/** The API's answer to a convert: the idea planned, its work made in IZM from 41 on. */
const convertedOf = (idea: Idea, request: ConvertIdeaRequest): ConvertedIdea => {
  const titles = [
    idea.title,
    ...(request.shape === 'epic' ? request.children.map((each) => each.title) : []),
  ];
  const items = titles.map((title, at) => recordOf(item(41 + at, { title })));
  return {
    idea: {
      ...idea,
      works: items.map((each) => ({
        itemId: each.id,
        state: 'open' as const,
        started: false,
        finishedAt: null,
      })),
    },
    eventId: id(990),
    items: [...items] as ConvertedIdea['items'],
  };
};

interface ConvertWorld {
  readonly sent: ConvertIdeaRequest[];
  readonly world: Awaited<ReturnType<typeof openIdeas>>;
}

/** Fikirler with `idea` open in its panel, the project (`project`) the only one in use; a convert answers as the server does. */
const openWith = async (
  idea: Idea,
  {
    project = PROJECT,
    path = `?tab=decided&idea=${idea.id}`,
    over = {},
    viewer = 'owner',
    strict = false,
  }: {
    readonly project?: ProjectDetail;
    readonly path?: string;
    readonly over?: Partial<Api>;
    readonly viewer?: 'owner' | 'member';
    readonly strict?: boolean;
  } = {},
): Promise<ConvertWorld> => {
  const sent: ConvertIdeaRequest[] = [];
  const world = await openIdeas(
    [idea],
    {
      projectOverview: () =>
        Promise.resolve({
          rows: [{ ...ROW, name: project.name }],
          noProjectCount: 0,
          myOpenCount: 0,
        }),
      project: () => Promise.resolve(project),
      convertIdea: (_workspace, _ideaId, request) => {
        sent.push(request);
        return Promise.resolve(convertedOf(idea, request));
      },
      ...over,
    },
    path,
    { viewer, strict },
  );
  return { sent, world };
};

/** The address the screen is at now. */
const addressOf = (opened: ConvertWorld['world']): string =>
  opened.view.world.history.stack.at(-1) ?? '';

const openDialog = async (): Promise<void> => {
  await click(within(panelOf()).getByRole('button', { name: 'Turn into work' }));
  await settle();
};

const childField = (number: number): HTMLInputElement =>
  within(dialog()).getByRole<HTMLInputElement>('textbox', { name: `Sub-item ${String(number)}` });

const type = async (field: HTMLInputElement, text: string): Promise<void> => {
  fireEvent.change(field, { target: { value: text } });
  await settle();
};

describe('the panel offers the convert', () => {
  test('on a Do with no work, to an owner: Turn into work opens the dialog on its first step, the focus on the shape chosen', async () => {
    const idea = aDecidedIdea('do', { title: 'Projeyi şablon olarak kaydet' });
    const { world } = await openWith(idea);
    expect(within(panelOf()).getByText('Decided: it can become work in a project')).toBeTruthy();
    await openDialog();
    expect(addressOf(world)).toContain('convert=work');
    const steps = within(dialog()).getByRole('list', { name: 'Steps' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(2);
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toContain('Shape');
    expectFocusOn(within(dialog()).getByRole('radio', { name: /One item/ }));
    expect(within(dialog()).getByText('Projeyi şablon olarak kaydet')).toBeTruthy();
  });

  test.each([
    ['a Later', aDecidedIdea('later')],
    ['a No', aDecidedIdea('no')],
    [
      'a Do made work',
      aDecidedIdea('do', {
        works: [{ itemId: id(41), state: 'open', started: false, finishedAt: null }],
      }),
    ],
  ])('not on %s', async (_name, idea) => {
    await openWith(idea);
    expect(within(panelOf()).queryByRole('button', { name: 'Turn into work' })).toBeNull();
  });

  test('a member is told who does it', async () => {
    await openWith(aDecidedIdea('do'), { viewer: 'member' });
    expect(within(panelOf()).queryByRole('button', { name: 'Turn into work' })).toBeNull();
    expect(panelOf().textContent).toContain('Owners and admins turn ideas into work');
  });
});

describe('one item', () => {
  test('Preview, then Create: sent once with the project and the status chosen, a toast, the idea’s panel again with the focus on its heading', async () => {
    const idea = aDecidedIdea('do', { number: 12 });
    const { sent, world } = await openWith(idea);
    await openDialog();
    await person().click(within(dialog()).getByRole('button', { name: /^Status:/ }));
    await person().click(
      await within(document.body).findByRole('menuitemradio', { name: 'In progress' }),
    );
    await settle();
    await click(inDialog('Preview'));
    expectFocusOn(within(dialog()).getByRole('heading', { name: 'Turn into work' }));
    expect(within(dialog()).getByText('IZM-?')).toBeTruthy();
    expect(
      within(dialog()).getByText('The work is created here; the idea becomes Planned'),
    ).toBeTruthy();
    await click(inDialog('Create the item'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ projectId: PROJECT_ID, shape: 'single', statusId: id(801) });
    expect(
      within(document.body)
        .queryAllByRole('dialog')
        .filter((each) => each.dataset['ideaPanel'] === undefined),
    ).toHaveLength(0);
    expect(toastText()).toContain('IZM-41 created; F-12 is Planned');
    expect(addressOf(world)).not.toContain('convert=');
    expectFocusOn(must(document.getElementById(must(panelOf().getAttribute('aria-labelledby')))));
  });

  test('the first open status is not sent: the server starts the work there itself', async () => {
    const { sent } = await openWith(aDecidedIdea('do'));
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Create the item'));
    expect(sent[0]).not.toHaveProperty('statusId');
    expect(sent[0]?.statusId).not.toBe(DONE);
    expect(TODO).toBeTruthy();
  });

  test('Back keeps what was chosen and gives it the focus; Escape closes the dialog onto the panel and sends nothing', async () => {
    const { sent } = await openWith(aDecidedIdea('do'));
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Back'));
    const single = within(dialog()).getByRole('radio', { name: /One item/ });
    expect(single.getAttribute('aria-checked')).toBe('true');
    expectFocusOn(single);
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    await settle();
    expect(sent).toHaveLength(0);
    expect(panelOf()).toBeTruthy();
  });

  test('a single key typed in the dialog is the dialog’s: J does not walk the list behind it', async () => {
    const idea = aDecidedIdea('do');
    const { world } = await openWith(idea);
    await openDialog();
    await press('j');
    expect(addressOf(world)).toContain(idea.id);
    expect(dialog()).toBeTruthy();
  });
});

describe('an epic with sub-items', () => {
  test('needs a named sub-item: Preview stops, says so and gives the first sub-item the focus; nothing is sent', async () => {
    const { sent } = await openWith(aDecidedIdea('do'), { project: WITH_EPIC });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await click(inDialog('Preview'));
    expect(within(dialog()).getByText('Write at least one sub-item for an epic')).toBeTruthy();
    expectFocusOn(childField(1));
    expect(childField(1).getAttribute('aria-invalid')).toBe('true');
    expect(sent).toHaveLength(0);
  });

  test('Enter names the next one; a removed row gives the focus to the row now in its place; the epic is sent with its sub-items', async () => {
    const idea = aDecidedIdea('do', { number: 7, title: 'Şablonlar' });
    const { sent } = await openWith(idea, { project: WITH_EPIC });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    // An unnamed row adds no other.
    fireEvent.keyDown(childField(1), { key: 'Enter' });
    await settle();
    expect(within(dialog()).queryByRole('textbox', { name: 'Sub-item 2' })).toBeNull();
    await type(childField(1), 'Şema');
    fireEvent.keyDown(childField(1), { key: 'Enter' });
    await settle();
    await type(childField(2), 'Yanlış satır');
    fireEvent.keyDown(childField(2), { key: 'Enter' });
    await settle();
    await type(childField(3), 'Akış');
    await click(inDialog('Remove sub-item 2'));
    expectFocusOn(childField(2));
    expect(childField(2).value).toBe('Akış');
    await click(inDialog('Preview'));
    expect(within(dialog()).getByText('Şablonlar')).toBeTruthy();
    expect(within(dialog()).getByText('Şema')).toBeTruthy();
    await click(inDialog('Create 3 items'));
    expect(sent[0]).toMatchObject({
      shape: 'epic',
      children: [{ title: 'Şema' }, { title: 'Akış' }],
    });
    expect(toastText()).toContain('IZM-41 created; F-7 is Planned');
  });

  test('left by accident, its sub-items are there again under the same convert; Cancel lets them go (#2483)', async () => {
    const lost: string[] = [];
    await openWith(aDecidedIdea('do'), {
      project: WITH_EPIC,
      over: {
        convertIdea: (_workspace, _ideaId, request) => {
          lost.push(request.id);
          return Promise.reject(new ApiError(503, 'INTERNAL', 'Lost.'));
        },
      },
    });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await type(childField(1), 'Birinci iş');
    await click(inDialog('Preview'));
    await click(inDialog('Create 2 items'));
    await press('Escape');
    await openDialog();
    expect(childField(1).value).toBe('Birinci iş');
    expect(within(dialog()).getByText('The draft you closed is back')).toBeTruthy();
    // Never on Clear, where Enter would let go what has just come back.
    expectFocusOn(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await click(inDialog('Add sub-item'));
    await type(childField(2), 'İkinci iş');
    expect([childField(1).value, childField(2).value]).toEqual(['Birinci iş', 'İkinci iş']);
    await click(inDialog('Preview'));
    await click(inDialog('Create 3 items'));
    expect(lost).toHaveLength(2);
    expect(lost[1]).toBe(lost[0]);
    await click(inDialog('Back'));
    await click(inDialog('Cancel'));
    await openDialog();
    expect(within(dialog()).queryByRole('textbox')).toBeNull();
    expect(within(dialog()).queryByText('The draft you closed is back')).toBeNull();
  });

  test('made by an earlier press whose answer was lost, it says so and keeps the sub-items named since (#2483)', async () => {
    const idea = aDecidedIdea('do', { number: 7 });
    const asked: ConvertIdeaRequest[] = [];
    let made: ConvertedIdea | null = null;
    const { world } = await openWith(idea, {
      project: WITH_EPIC,
      over: {
        idea: () => Promise.resolve({ idea: made?.idea ?? idea, notes: [], events: [] }),
        referencedItems: () => Promise.resolve([WORK]),
        convertIdea: (_workspace, _ideaId, request) => {
          asked.push(request);
          if (made !== null) return Promise.resolve(made);
          made = convertedOf(idea, request);
          return Promise.reject(new ApiError(0, 'NETWORK', 'Lost.'));
        },
      },
    });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await type(childField(1), 'Birinci iş');
    await click(inDialog('Preview'));
    await click(inDialog('Create 2 items'));
    await click(inDialog('Back'));
    await click(inDialog('Add sub-item'));
    await type(childField(2), 'İkinci iş');
    await click(inDialog('Preview'));
    await click(inDialog('Create 3 items'));
    await settle();
    expect(asked).toHaveLength(2);
    expect(toastText()).toContain('had been made already');
    expect(addressOf(world)).toContain('convert=work');
    const kept = within(dialog()).getByRole('list', { name: /Sub-items you named/ });
    expect(
      within(kept)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['İkinci iş']);
  });

  test('once made, nothing of it is kept, though the idea is without work again (#2483)', async () => {
    const idea = aDecidedIdea('do');
    await openWith(idea, {
      project: WITH_EPIC,
      over: {
        // Its work deleted since: a Do with no work, which converts anew.
        idea: () => Promise.resolve({ idea, notes: [], events: [] }),
        convertIdea: (_workspace, _ideaId, request) =>
          Promise.resolve({ ...convertedOf(idea, request), idea }),
      },
    });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await type(childField(1), 'Birinci iş');
    await click(inDialog('Preview'));
    await click(inDialog('Create 2 items'));
    await settle();
    await openDialog();
    expect(within(dialog()).queryByRole('textbox')).toBeNull();
    expect(within(dialog()).queryByText('The draft you closed is back')).toBeNull();
  });

  test('the last row removed gives the focus to Add', async () => {
    await openWith(aDecidedIdea('do'), { project: WITH_EPIC });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await click(inDialog('Remove sub-item 1'));
    expectFocusOn(inDialog('Add sub-item'));
  });

  test('a project with no epic type offers none: the choice says why and is not taken', async () => {
    await openWith(aDecidedIdea('do'));
    await openDialog();
    const epic = within(dialog()).getByRole('radio', { name: /Epic with sub-items/ });
    expect(epic.getAttribute('aria-disabled')).toBe('true');
    expect(within(dialog()).getByText('This project has no epic type')).toBeTruthy();
    await click(epic);
    expect(epic.getAttribute('aria-checked')).toBe('false');
  });
});

describe('a convert the server refuses', () => {
  test('is said in the dialog, which stays; Create again sends the same convert', async () => {
    let calls = 0;
    const sent: ConvertIdeaRequest[] = [];
    const idea = aDecidedIdea('do');
    await openWith(idea, {
      over: {
        convertIdea: (_workspace, _ideaId, request) => {
          sent.push(request);
          calls += 1;
          return calls === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'No.'))
            : Promise.resolve(convertedOf(idea, request));
        },
      },
    });
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Create the item'));
    expect(within(dialog()).getByText(/^The work was not created/)).toBeTruthy();
    await click(inDialog('Create the item'));
    expect(sent).toHaveLength(2);
    expect(sent[1]?.id).toBe(must(sent[0]).id);
    expect(toastText()).toContain('created');
  });

  test('a conflict (converted meanwhile) reads the idea again, and the dialog says what it became', async () => {
    const idea = aDecidedIdea('do', { number: 9 });
    const made: Idea = {
      ...idea,
      works: [{ itemId: id(41), state: 'open', started: false, finishedAt: null }],
    };
    let converted = false;
    await openWith(idea, {
      over: {
        idea: () => Promise.resolve({ idea: converted ? made : idea, notes: [], events: [] }),
        convertIdea: () => {
          converted = true;
          return Promise.reject(new ApiError(409, 'IDEA_ALREADY_CONVERTED', 'No.'));
        },
        referencedItems: () => Promise.resolve([WORK]),
      },
    });
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Create the item'));
    await settle();
    expect(dialog().textContent).toContain('F-9 has already become IZM-41');
  });

  test('closed while it sends, the work is still said, but the screen stays where the person went', async () => {
    const idea = aDecidedIdea('do', { number: 11 });
    let answer: (made: ConvertedIdea) => void = () => undefined;
    const asked: ConvertIdeaRequest[] = [];
    const { world } = await openWith(idea, {
      over: {
        convertIdea: (_workspace, _ideaId, request) => {
          asked.push(request);
          return new Promise<ConvertedIdea>((resolve) => {
            answer = resolve;
          });
        },
      },
    });
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Create the item'));
    expect(inDialog('Creating')).toBeTruthy();
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    await settle();
    // The panel closed too: the person has moved on from this idea.
    await press('Escape');
    expect(addressOf(world)).not.toContain(idea.id);
    answer(convertedOf(idea, must(asked[0])));
    await settle();
    expect(toastText()).toContain('IZM-41 created; F-11 is Planned');
    expect(addressOf(world)).not.toContain(idea.id);
  });
});

describe('the shape step, by keyboard and pointer', () => {
  test('the arrows move the choice between the shapes, past an epic the project does not offer', async () => {
    await openWith(aDecidedIdea('do'), { project: WITH_EPIC });
    await openDialog();
    const single = within(dialog()).getByRole('radio', { name: /One item/ });
    const epic = within(dialog()).getByRole('radio', { name: /Epic with sub-items/ });
    fireEvent.keyDown(single, { key: 'ArrowRight' });
    await settle();
    expectFocusOn(epic);
    expect(epic.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(epic, { key: 'ArrowUp' });
    await settle();
    expectFocusOn(single);
    fireEvent.keyDown(single, { key: 'Tab' });
    expect(single.getAttribute('aria-checked')).toBe('true');
  });

  test('in a project with no epic type the arrows stay on One item', async () => {
    await openWith(aDecidedIdea('do'));
    await openDialog();
    const single = within(dialog()).getByRole('radio', { name: /One item/ });
    fireEvent.keyDown(single, { key: 'ArrowLeft' });
    await settle();
    expectFocusOn(single);
    expect(single.getAttribute('aria-checked')).toBe('true');
  });

  test('Add sub-item adds rows up to the most an epic is given, then says so', async () => {
    await openWith(aDecidedIdea('do'), { project: WITH_EPIC });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    for (let row = 1; row < IDEA_CONVERT_CHILDREN_MAX; row += 1)
      await click(inDialog('Add sub-item'));
    expect(within(dialog()).getAllByRole('textbox')).toHaveLength(IDEA_CONVERT_CHILDREN_MAX);
    expect(inDialog('Add sub-item').getAttribute('aria-disabled')).toBe('true');
    expect(
      within(dialog()).getByText(
        `You can add at most ${String(IDEA_CONVERT_CHILDREN_MAX)} sub-items at once`,
      ),
    ).toBeTruthy();
    await click(inDialog('Add sub-item'));
    expect(within(dialog()).getAllByRole('textbox')).toHaveLength(IDEA_CONVERT_CHILDREN_MAX);
  });

  test('a sub-item past the title’s limit stops Preview on its own row', async () => {
    const { sent } = await openWith(aDecidedIdea('do'), { project: WITH_EPIC });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await type(childField(1), 'Şema');
    await click(inDialog('Add sub-item'));
    await type(childField(2), 'ş'.repeat(IDEA_TITLE_MAX + 1));
    await click(inDialog('Preview'));
    expectFocusOn(childField(2));
    expect(childField(2).getAttribute('aria-invalid')).toBe('true');
    expect(sent).toHaveLength(0);
  });

  test('an epic kept while another project without an epic type is chosen stops on the shape', async () => {
    const other: ProjectDetail = { ...PROJECT, id: id(701), name: 'Pazarlama sitesi', key: 'PZR' };
    await openWith(aDecidedIdea('do'), {
      project: WITH_EPIC,
      over: {
        projectOverview: () =>
          Promise.resolve({
            rows: [
              { ...ROW, name: WITH_EPIC.name },
              { ...ROW, projectId: other.id, name: other.name },
            ],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
        project: (_workspace, projectId) =>
          Promise.resolve(projectId === other.id ? other : WITH_EPIC),
      },
    });
    await openDialog();
    await click(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
    await type(childField(1), 'Şema');
    await person().click(within(dialog()).getByRole('button', { name: /^Project:/ }));
    await person().click(
      await within(document.body).findByRole('menuitemradio', { name: other.name }),
    );
    await settle();
    await click(inDialog('Preview'));
    expect(
      within(dialog()).getByText(
        'This project has no epic type: make it one item, or choose another project',
      ),
    ).toBeTruthy();
    expectFocusOn(within(dialog()).getByRole('radio', { name: /Epic with sub-items/ }));
  });
});

describe('the preview and the work made', () => {
  test('a bug’s severity is its priority, and the toast’s Open item opens the work', async () => {
    const bug = aDecidedIdea('do', {
      number: 14,
      detail: {
        kind: 'bug',
        severity: 'high',
        environment: null,
        steps: null,
        expected: null,
        actual: null,
      },
    });
    const { world } = await openWith(bug);
    await openDialog();
    await click(inDialog('Preview'));
    expect(within(dialog()).getByText('High, because the bug’s severity is High')).toBeTruthy();
    await click(inDialog('Create the item'));
    await settle();
    // The panel names the work too: the toast's own action is the one beside the toast's words.
    const action = must(
      within(document.body)
        .getAllByRole('button', { name: 'Open item' })
        .find((each) => each.parentElement?.textContent.includes('F-14 is Planned') === true),
    );
    await click(action);
    expect(addressOf(world)).toContain(recordOf(item(41)).id);
  });

  test('a merged idea says it does not become work', async () => {
    const merged = anIdea({ number: 15, state: { status: 'merged', mergedIntoId: id(3) } });
    await openWith(merged, { path: `?tab=decided&idea=${merged.id}&convert=work` });
    expect(dialog().textContent).toContain('F-15 was merged into another idea');
  });
});

describe('under StrictMode, as the app runs in dev', () => {
  test('a convert made closes the dialog onto the panel, as it does once mounted', async () => {
    const idea = aDecidedIdea('do', { number: 13 });
    const { world } = await openWith(idea, { strict: true });
    await openDialog();
    await click(inDialog('Preview'));
    await click(inDialog('Create the item'));
    expect(addressOf(world)).not.toContain('convert=');
    expect(
      within(document.body)
        .queryAllByRole('dialog')
        .filter((each) => each.dataset['ideaPanel'] === undefined),
    ).toHaveLength(0);
  });
});

describe('a project with no open status', () => {
  test('stops at Preview: said, the project picker takes the focus to choose another', async () => {
    const closed: ProjectDetail = {
      ...PROJECT,
      statuses: PROJECT.statuses.filter((each) => each.category === 'done'),
    };
    const { sent } = await openWith(aDecidedIdea('do'), { project: closed });
    await openDialog();
    await click(inDialog('Preview'));
    expect(
      within(dialog()).getByText(
        'This project has no open status to start the work in. Choose another project',
      ),
    ).toBeTruthy();
    expectFocusOn(within(dialog()).getByRole('button', { name: /^Project:/ }));
    expect(sent).toHaveLength(0);
  });
});

/** The work an idea already became, as a reference reads it. */
const WORK: ReferencedItem = {
  id: id(41),
  key: 'IZM-41',
  title: 'İş',
  state: 'open',
  statusName: 'To do',
  statusTone: 'neutral',
  statusGlyph: 'dashed',
  assigneeId: null,
  dueOn: null,
  projectId: PROJECT_ID,
  projectName: PROJECT.name,
  archived: false,
};

describe('an idea that cannot become work says why', () => {
  const reasonOn = async (idea: Idea, viewer: 'owner' | 'member' = 'owner'): Promise<string> => {
    await openWith(idea, {
      path: `?tab=decided&idea=${idea.id}&convert=work`,
      viewer,
      over: { referencedItems: () => Promise.resolve([WORK]) },
    });
    const text = dialog().textContent;
    expectFocusOn(inDialog('Back to the idea'));
    await click(inDialog('Back to the idea'));
    return text;
  };

  test('to a member, opened by its address', async () => {
    expect(await reasonOn(aDecidedIdea('do'), 'member')).toContain(
      'Owners and admins turn ideas into work',
    );
  });

  test('a No', async () => {
    expect(await reasonOn(aDecidedIdea('no', { number: 5 }))).toContain('F-5 was decided No');
  });

  test('a Do already made work names the work and opens it', async () => {
    const made = aDecidedIdea('do', {
      number: 6,
      works: [{ itemId: id(41), state: 'open', started: false, finishedAt: null }],
    });
    const { world } = await openWith(made, {
      path: `?tab=decided&idea=${made.id}&convert=work`,
      over: { referencedItems: () => Promise.resolve([WORK]) },
    });
    expect(dialog().textContent).toContain('F-6 has already become IZM-41');
    await click(inDialog('Open item'));
    expect(addressOf(world)).toContain(id(41));
  });

  test('an idea not decided yet', async () => {
    expect(await reasonOn(anIdea({ number: 8 }))).toContain('F-8 is not decided yet');
  });
});
