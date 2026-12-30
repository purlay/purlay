/**
 * What a form that connects to another service keeps, by the kind of each field (D-520, rule 12): what a field is for, and never
 * what else was pasted in it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook, type RenderHookResult } from '@testing-library/react';
import { useBegunDraft, type BegunDraft } from '../../data/use-begun-draft';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { connectionDraft, type ConnectionFieldKind } from './connection-keeping';

installDom();
afterEach(personLeft);

interface Fields {
  readonly name: string;
  readonly field: string;
}

const PASTED = 'https://ayse:s3cret@mail.example.com:587/x';

/** `value` typed in a field of `kind` and left: what the form holds when it opens next, and whether it asks for the field again. */
const leftIn = (kind: ConnectionFieldKind, value: string): readonly [string, boolean] => {
  const form = connectionDraft<Fields>({
    name: 'text',
    field: kind,
  });
  const opening = (): RenderHookResult<BegunDraft<Fields>, unknown> =>
    renderHook(() =>
      useBegunDraft(form, { userId: 'ayse', about: 'w1', empty: { name: '', field: '' } }),
    );
  const first = opening();
  act(() => {
    first.result.current.change({ name: 'Şube' });
  });
  act(() => {
    first.result.current.change({ field: value });
  });
  first.unmount();
  const { draft, notKept } = opening().result.current;
  return [draft.field, notKept.includes('field')];
};

describe('what a field of a connection keeps', () => {
  const kept: readonly (readonly [ConnectionFieldKind, string])[] = [
    ['text', 'Şube sunucusu'],
    ['address', 'https://login.example.com/realms/main'],
    ['host', 'mail.example.com'],
    ['port', '587'],
    ['choice', '0199155c-6200-7b7f-8c11-0000000000f1'],
  ];
  for (const [kind, value] of kept)
    test(`${kind} keeps what it is for`, () => {
      expect(leftIn(kind, value)).toEqual([value, false]);
    });

  for (const kind of ['text', 'address', 'host', 'port', 'secret'] as const)
    test(`${kind} keeps no address with a password in it, and asks for the field again`, () => {
      expect(leftIn(kind, PASTED)).toEqual(['', true]);
    });
});
