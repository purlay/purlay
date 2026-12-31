/**
 * Where the front door leads (`front-door.ts`): an invitation in hand first, then the native application's question, then the
 * first workspace, and nowhere for a person with none. The order is asked by `/` and by the sign-in card alike.
 */
import { describe, expect, test } from 'bun:test';
import { aSession } from '../../testing/fixtures';
import { frontDoorTarget } from './front-door';

const { memberships } = aSession();

describe('the front door', () => {
  test('an invitation in hand is where the person was going, whatever else waits', () => {
    expect(frontDoorTarget({ invited: true, asked: true, back: null }, memberships)).toEqual({
      to: 'waiting',
      href: '/invite',
    });
  });

  test('then the native application that is waiting for its answer', () => {
    expect(frontDoorTarget({ invited: false, asked: true, back: null }, memberships)).toEqual({
      to: 'waiting',
      href: '/sign-in/native',
    });
  });

  test('then the page they signed out of to sign in again, before the workspace and without one (D-546)', () => {
    const back = { path: '/server/users', act: 'grant' } as const;
    const target = { to: 'back', href: '/server/users', act: 'grant' } as const;
    expect(frontDoorTarget({ invited: false, asked: false, back }, memberships)).toEqual(target);
    expect(frontDoorTarget({ invited: false, asked: false, back }, [])).toEqual(target);
    expect(frontDoorTarget({ invited: true, asked: false, back }, memberships).to).toBe('waiting');
    expect(frontDoorTarget({ invited: false, asked: true, back }, memberships).to).toBe('waiting');
  });

  test('then the first workspace', () => {
    expect(frontDoorTarget({ invited: false, asked: false, back: null }, memberships)).toEqual({
      to: 'workspace',
      href: '/w/acme',
    });
  });

  test('and nowhere for a person with no workspace', () => {
    expect(frontDoorTarget({ invited: false, asked: false, back: null }, [])).toEqual({
      to: 'stay',
    });
  });
});
