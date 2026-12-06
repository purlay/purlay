import { describe, expect, test } from 'bun:test';
import {
  effectiveModules,
  type EffectiveModulesInput,
  type EntitlementCandidate,
  type EntitlementRow,
} from './entitlement';

const NOW = new Date('2026-11-07T12:00:00Z');
const HOUR_MS = 3_600_000;

const chat: EntitlementCandidate = { id: 'chat', requires: [], entitlement: 'always' };
const tickets: EntitlementCandidate = { id: 'tickets', requires: [] };
const tasks: EntitlementCandidate = { id: 'tasks', requires: ['tickets'], entitlement: 'grant' };
const running = [chat, tickets, tasks];

const row = (
  module: string,
  state: 'on' | 'off',
  validUntil: Date | null = null,
): EntitlementRow => ({ module, state, validUntil });

const effective = (input: Partial<EffectiveModulesInput>): string[] =>
  [...effectiveModules({ running, rows: [], mode: 'open', now: NOW, ...input })].sort();

describe('the modules a workspace may use', () => {
  test('in open mode a workspace with no row has every module the process runs', () => {
    expect(effective({})).toEqual(['chat', 'tasks', 'tickets']);
  });

  test('in managed mode a workspace with no row has only what is not a grant', () => {
    expect(effective({ mode: 'managed' })).toEqual(['chat']);
  });

  test('an off row closes a module in open mode and an on row opens one in managed mode', () => {
    expect(effective({ rows: [row('tickets', 'off')] })).toEqual(['chat']);
    expect(effective({ mode: 'managed', rows: [row('tickets', 'on')] })).toEqual([
      'chat',
      'tickets',
    ]);
  });

  test('no row, however it is written, takes away what a module declares always', () => {
    expect(effective({ mode: 'managed', rows: [row('chat', 'off')] })).toEqual(['chat']);
    expect(effective({ rows: [row('chat', 'off')] })).toEqual(['chat', 'tasks', 'tickets']);
  });

  test('a module whose requirement is not granted is not either, and the loss follows the chain', () => {
    expect(effective({ mode: 'managed', rows: [row('tasks', 'on')] })).toEqual(['chat']);
    expect(effective({ rows: [row('tickets', 'off')] })).toEqual(['chat']);
    const chain = [
      { id: 'a', requires: [] },
      { id: 'b', requires: ['a'] },
      { id: 'c', requires: ['b'] },
    ];
    expect(
      effective({ running: chain, mode: 'managed', rows: [row('b', 'on'), row('c', 'on')] }),
    ).toEqual([]);
    expect(effective({ running: chain, rows: [row('a', 'off')] })).toEqual([]);
  });

  test('a requirement that is not run takes its dependant out', () => {
    expect(effective({ running: [tasks] })).toEqual([]);
  });

  test('a row that has run out is read as no row', () => {
    const lapsed = new Date(NOW.getTime() - HOUR_MS);
    expect(effective({ rows: [row('tickets', 'off', lapsed)] })).toEqual([
      'chat',
      'tasks',
      'tickets',
    ]);
    expect(effective({ mode: 'managed', rows: [row('tickets', 'on', lapsed)] })).toEqual(['chat']);
  });

  test('a row is valid up to the instant it names and not at it', () => {
    const later = new Date(NOW.getTime() + 1);
    expect(effective({ mode: 'managed', rows: [row('tickets', 'on', later)] })).toEqual([
      'chat',
      'tickets',
    ]);
    expect(effective({ mode: 'managed', rows: [row('tickets', 'on', NOW)] })).toEqual(['chat']);
  });

  test('a row for a module the process does not run adds nothing', () => {
    expect(effective({ mode: 'managed', rows: [row('mail', 'on')] })).toEqual(['chat']);
  });

  test('the refusal wins if a module is handed two rows', () => {
    expect(
      effective({ mode: 'managed', rows: [row('tickets', 'on'), row('tickets', 'off')] }),
    ).toEqual(['chat']);
  });

  test('the set is the same however the rows and the modules are ordered, and asking again changes nothing', () => {
    const rows = [row('tickets', 'on'), row('tasks', 'on')];
    const forward = effective({ mode: 'managed', rows });
    expect(effective({ mode: 'managed', rows: [...rows].reverse() })).toEqual(forward);
    expect(effective({ mode: 'managed', rows, running: [...running].reverse() })).toEqual(forward);
    const again = effectiveModules({
      running: running.filter((m) => forward.includes(m.id)),
      rows,
      mode: 'managed',
      now: NOW,
    });
    expect([...again].sort()).toEqual(forward);
  });

  test('no process runs nothing for a workspace in either mode', () => {
    expect(effective({ running: [] })).toEqual([]);
    expect(effective({ running: [], mode: 'managed', rows: [row('tickets', 'on')] })).toEqual([]);
  });
});

describe('the modules the administrator has stopped (D-296)', () => {
  const stopped = (...ids: string[]): ReadonlySet<string> => new Set(ids);

  test('leave every workspace’s set, whatever it is granted and in either mode', () => {
    expect(effective({ suspended: stopped('tickets') })).toEqual(['chat']);
    expect(
      effective({ mode: 'managed', rows: [row('tickets', 'on')], suspended: stopped('tickets') }),
    ).toEqual(['chat']);
  });

  test('take with them the modules that require them, and give them back together', () => {
    expect(effective({ suspended: stopped('tickets') })).not.toContain('tasks');
    expect(effective({ suspended: stopped() })).toEqual(['chat', 'tasks', 'tickets']);
  });

  test('do not spare a module that is always granted, which is why stopping one asks to be confirmed', () => {
    expect(effective({ suspended: stopped('chat') })).toEqual(['tasks', 'tickets']);
  });

  test('are a stop and nothing else: a name no process runs changes nothing, and an empty stop changes nothing', () => {
    expect(effective({ suspended: stopped('mail') })).toEqual(['chat', 'tasks', 'tickets']);
    expect(effective({ suspended: stopped() })).toEqual(effective({}));
  });
});
