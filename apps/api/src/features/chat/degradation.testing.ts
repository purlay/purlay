/**
 * Chat without projects (D-291, D-391): no port answers for a work item, so a body that refers to one is refused
 * (`references/references.integration.test.ts` runs the refusal) and the messages that mention an item are a route that
 * answers nothing (`references/mentions.integration.test.ts`); and no message becomes an idea.
 */
import { expect } from 'bun:test';
import type { Degradation } from '../../testing/degradation';
import type { chatModule } from './module';

export const degradation: Degradation<typeof chatModule.manifest> = {
  projects: ({ composition, runs }): void => {
    expect(runs('projects')).toBe(false);
    expect(composition.ports['projects.records']).toBeUndefined();
    // No door to Fikirler: `POST /api/messages/:messageId/idea` answers `404 ROUTE_NOT_FOUND` (`http/message-idea.integration.test.ts`).
    expect(composition.ports['projects.ideas']).toBeUndefined();
  },
};
