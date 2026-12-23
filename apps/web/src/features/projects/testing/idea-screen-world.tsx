/**
 * Fikirler's screen as its tests open it (D-450, D-452): the real frame over a hand-written API that answers from the ideas
 * a test gives, and records what a person's changes sent. A test names only what it is about: the ideas, the one method it
 * wants answered otherwise, the address, and who is looking (an owner by default).
 */
import { fireEvent } from '@testing-library/react';
import type {
  CaptureIdeaRequest,
  DecideIdeaRequest,
  Idea,
  IdeaChange,
  MeResponse,
  ScoreIdeaRequest,
} from '@purlay/types';
import { StrictMode } from 'react';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { Toaster } from '../../../ui/toast';
import { renderApp } from '../../../testing/render';
import { aDecision, anIdea, resolving } from './idea-world';
import { must, settle } from './project-world';

/** Who is looking: an owner or an admin decides, a member does not, a guest has no place at all. */
export type IdeasViewer = 'owner' | 'admin' | 'member' | 'guest';

export const meAs = (viewer: IdeasViewer): MeResponse => {
  const session = aSession();
  return {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: viewer === 'guest' ? 'member' : viewer,
      ...(viewer === 'guest'
        ? {
            access: {
              kind: 'guest' as const,
              historySince: '2026-11-01T08:00:00.000Z',
              expiresAt: null,
            },
          }
        : {}),
    })),
  };
};

export interface IdeasSent {
  readonly captures: CaptureIdeaRequest[];
  readonly scores: ScoreIdeaRequest[];
  readonly decisions: DecideIdeaRequest[];
  readonly undone: string[];
}

/** The screen at `path` (a query after the place's own address), drawn and settled. */
export const openIdeas = async (
  ideas: readonly Idea[],
  over: Partial<Api> = {},
  path = '',
  /** `strict`: under StrictMode, as the app runs in dev (mounted, unmounted, mounted again). */
  options: { readonly viewer?: IdeasViewer; readonly strict?: boolean } = {},
): Promise<{ readonly view: Awaited<ReturnType<typeof renderApp>>; readonly sent: IdeasSent }> => {
  // The screen and the parts it loads on demand, read before it is drawn: `settle` waits a fixed number of turns, and a cold
  // chunk can take more.
  await Promise.all([
    import('../ideas/ideas-screen'),
    import('../ideas/convert-dialog'),
    import('../ideas/lifecycle-view'),
    import('../ideas/review-session'),
  ]);
  const sent: IdeasSent = { captures: [], scores: [], decisions: [], undone: [] };
  // The ideas a capture made are known to the server from then on.
  const captured: Idea[] = [];
  const byId = (ideaId: string): Idea =>
    must([...ideas, ...captured].find((each) => each.id === ideaId));
  // The shell's toaster stands beside the screen, as in the app: a notice said after the screen is left is drawn there.
  const frame = (
    <>
      <Outlet />
      <Toaster dismissLabel="Dismiss" />
    </>
  );
  const screen = options.strict === true ? <StrictMode>{frame}</StrictMode> : frame;
  const view = await renderApp(screen, {
    path: `/w/acme/projects/ideas${path}`,
    api: aSignedInApi({
      me: () => Promise.resolve(meAs(options.viewer ?? 'owner')),
      members: () => Promise.resolve([]),
      ideas: (_workspace, query) =>
        Promise.resolve({
          // Fikirden ürüne reads every idea, merged ones included.
          data: ideas.filter((each) =>
            query.view === 'lifecycle'
              ? true
              : query.view === 'decided'
                ? each.state.status === 'decided'
                : each.state.status === 'new' || each.state.status === 'evaluating',
          ),
          nextCursor: null,
        }),
      idea: (_workspace, ideaId) => Promise.resolve({ idea: byId(ideaId), notes: [], events: [] }),
      ideaSummary: () => Promise.resolve({ unseen: 0 }),
      markIdeaSeen: () => Promise.resolve(),
      // The work an idea became, as the reference resolve answers it: none of it seen, unless a test says.
      referencedItems: resolving(),
      captureIdea: (_workspace, request) => {
        sent.captures.push(request);
        const made = anIdea({
          id: request.id,
          number: 900 + sent.captures.length,
          title: request.title,
        });
        captured.push(made);
        return Promise.resolve(made);
      },
      scoreIdea: (_workspace, ideaId, request) => {
        sent.scores.push(request);
        return Promise.resolve({
          ...byId(ideaId),
          state: { status: 'evaluating' },
          score: { ...request, scoredBy: null, scoredAt: '2026-12-20T09:00:00.000Z' },
        } as Idea);
      },
      decideIdea: (_workspace, ideaId, request) => {
        sent.decisions.push(request);
        const change: IdeaChange = {
          idea: { ...byId(ideaId), state: { status: 'decided', decision: aDecision('no') } },
          eventId: '0190a000-0000-7000-8000-00000000e001',
        };
        return Promise.resolve(change);
      },
      undoIdea: (_workspace, ideaId, eventId) => {
        sent.undone.push(eventId);
        return Promise.resolve(byId(ideaId));
      },
      ...over,
    }),
  });
  await settle();
  return { view, sent };
};

export const panelOf = (): HTMLElement =>
  must(document.querySelector<HTMLElement>('[data-idea-panel]'));

/** The decision bar's reason, open once Y, S or H is pressed in the panel. */
export const reasonOf = (): HTMLTextAreaElement =>
  must(panelOf().querySelector<HTMLTextAreaElement>('textarea[id$="-reason"]'));

/** A single key where the focus is, then the screen settled. */
export const press = async (key: string): Promise<void> => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
  await settle();
};

/** Runs `body` on a phone's width: the width queries (`width <`) match. */
export const onPhone = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query.includes('max-width') || query.startsWith('(width <'),
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList,
  });
  try {
    await body();
  } finally {
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};
