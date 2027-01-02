/**
 * A chat message's references to work items (D-391): the send and the edit index what the body names, in their transaction, and
 * only items its author may see now in the same workspace; the tombstone takes the rows with the words. Every refusal is the one
 * `400` on the words, whatever the reason, so the author learns nothing they could not see.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { ITEM_REFERENCES_PER_TEXT_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { withinRequest } from '../../../platform/logging';
import { noPorts, type ModulePorts } from '../../../platform/ports/module-ports';
import { aRoom } from '../../../testing/rooms';
import { aDatabaseThatMustNotBeTouched } from '../../../testing/doubles';
import { attempt, inSavepoint } from '../../../testing/attempt';
import type { ChannelContext } from '../channels/guard';
import { sendMessage } from '../messages/messages';
import { reviseMessage } from '../messages/edit';
import { removeMessage } from '../messages/delete';
import { anItem, projectsPorts } from '../../../testing/item-references';
import { countStatements } from '../../../testing/statement-counter';

afterAll(closeIntegrationDatabase);
const NOW = new Date('2026-12-10T12:00:00Z');
const clock = fixedClock(NOW);

const send = async (
  db: Executor,
  context: ChannelContext,
  id: string,
  content: string,
  ports: ModulePorts = projectsPorts(db),
): Promise<unknown> =>
  await sendMessage(db, clock, context, { id, content }, undefined, undefined, ports);

const revise = async (
  db: Transaction,
  userId: string,
  id: string,
  content: string,
): Promise<unknown> =>
  await reviseMessage(db, clock, userId, id, content, undefined, undefined, projectsPorts(db));

const indexed = async (db: Executor, id: string): Promise<readonly string[]> =>
  (
    await db
      .selectFrom('message_record_references')
      .select('record_id')
      .where('message_id', '=', id)
      .orderBy('record_id')
      .execute()
  ).map((row) => row.record_id);

const ref = itemReferenceMarkdown;

describe('integration: a message refers to work items', () => {
  test('a send indexes each item the body names once, and not one in code', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const login = await anItem(db, room.workspaceId, NOW);
      const docs = await anItem(db, room.workspaceId, NOW);
      const id = messageId(NOW);
      await send(
        db,
        ada.context,
        id,
        `${ref(login, 'WEB-1')} and ${ref(docs, 'WEB-2')}, again ${ref(login, 'WEB-1')} \`${ref(docs, 'x')}\``,
      );
      expect(await indexed(db, id)).toEqual([login, docs].sort());
      expect(
        await db
          .selectFrom('message_record_references')
          .select(['workspace_id', 'channel_id', 'module', 'record_type'])
          .where('message_id', '=', id)
          .executeTakeFirstOrThrow(),
      ).toEqual({
        workspace_id: room.workspaceId,
        channel_id: room.channelId,
        module: 'projects',
        record_type: 'work_item',
      });
    });
  });

  test('an item of another workspace, a deleted one and an id of nothing are one refusal, and nothing is written', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const elsewhere = await aRoom(db, ['bob']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const foreign = await anItem(db, elsewhere.workspaceId, NOW);
      const deleted = await anItem(db, room.workspaceId, NOW);
      await db.deleteFrom('work_items').where('id', '=', deleted).execute();
      for (const target of [foreign, deleted, messageId(NOW)]) {
        const id = messageId(NOW);
        const outcome = await inSavepoint(
          db,
          async () => await send(db, ada.context, id, ref(target, 'X-1')),
        );
        expect(outcome).toMatchObject({
          taken: false,
          error: {
            body: {
              code: 'VALIDATION_FAILED',
              details: { fields: { content: expect.any(String) as string } },
            },
          },
        });
        expect(
          await db.selectFrom('messages').select('id').where('id', '=', id).executeTakeFirst(),
        ).toBeUndefined();
      }
    });
  });

  test('a guest let into chat alone, and a server without projects, refer to nothing', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada', 'gus']);
      const ada = room.members['ada'];
      const gus = room.members['gus'];
      if (ada === undefined || gus === undefined) throw new Error('incomplete room');
      await db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: ['chat'] })
        .where('user_id', '=', gus.userId)
        .execute();
      const item = await anItem(db, room.workspaceId, NOW);
      const content = ref(item, 'WEB-1');
      expect(
        await attempt(db, async () => await send(db, gus.context, messageId(NOW), content)),
      ).toBe('VALIDATION_FAILED');
      expect(
        await attempt(
          db,
          async () => await send(db, ada.context, messageId(NOW), content, noPorts),
        ),
      ).toBe('VALIDATION_FAILED');
      // The same guest let into projects too refers to it.
      await db
        .updateTable('workspace_members')
        .set({ guest_modules: ['chat', 'projects'] })
        .where('user_id', '=', gus.userId)
        .execute();
      expect(
        await attempt(db, async () => await send(db, gus.context, messageId(NOW), content)),
      ).toBe('taken');
    });
  });

  test(`a body referring to more than ${String(ITEM_REFERENCES_PER_TEXT_MAX)} items is refused`, async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const ids: string[] = [];
      for (let index = 0; index <= ITEM_REFERENCES_PER_TEXT_MAX; index += 1)
        ids.push(await anItem(db, room.workspaceId, NOW));
      const words = (some: readonly string[]): string => some.map((id) => ref(id, 'K-1')).join(' ');
      expect(
        await attempt(db, async () => await send(db, ada.context, messageId(NOW), words(ids))),
      ).toBe('VALIDATION_FAILED');
      const id = messageId(NOW);
      await send(db, ada.context, id, words(ids.slice(1)));
      expect(await indexed(db, id)).toHaveLength(ITEM_REFERENCES_PER_TEXT_MAX);
    });
  });

  test('an edit replaces the rows, and keeps a reference the message already had to an item since deleted', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const first = await anItem(db, room.workspaceId, NOW);
      const second = await anItem(db, room.workspaceId, NOW);
      const third = await anItem(db, room.workspaceId, NOW);
      const id = messageId(NOW);
      await send(db, ada.context, id, `${ref(first, 'A-1')} ${ref(second, 'A-2')}`);
      await db.deleteFrom('work_items').where('id', '=', second).execute();
      await revise(db, ada.userId, id, `${ref(second, 'A-2')} now ${ref(third, 'A-3')}`);
      expect(await indexed(db, id)).toEqual([second, third].sort());
      // A reference the message did not have is asked as a send's is, and the refusal changes nothing.
      expect(
        await attempt(db, async () => await revise(db, ada.userId, id, ref(messageId(NOW), 'A-9'))),
      ).toBe('VALIDATION_FAILED');
      expect(await indexed(db, id)).toEqual([second, third].sort());
      await revise(db, ada.userId, id, 'no references now');
      expect(await indexed(db, id)).toEqual([]);
    });
  });

  test('the item is asked on the send’s own transaction, never on a second connection (D-391)', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const item = await anItem(db, room.workspaceId, NOW);
      const id = messageId(NOW);
      // Built on a database that throws when asked: only the transaction the send hands it may be used.
      await send(
        db,
        ada.context,
        id,
        ref(item, 'A-1'),
        projectsPorts(aDatabaseThatMustNotBeTouched()),
      );
      expect(await indexed(db, id)).toEqual([item]);
    });
  });

  test('a workspace not granted projects refers to nothing, whichever door the send came through (D-391)', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const item = await anItem(db, room.workspaceId, NOW);
      const under = async (granted: readonly string[]): Promise<string> =>
        await withinRequest(
          {
            requestId: 'frame-or-worker',
            startedAt: 0,
            entitlements: { effective: () => new Set(granted), refused: () => undefined },
          },
          async () =>
            await attempt(
              db,
              async () => await send(db, ada.context, messageId(NOW), ref(item, 'A-1')),
            ),
        );
      expect(await under(['chat'])).toBe('VALIDATION_FAILED');
      expect(await under(['chat', 'projects'])).toBe('taken');
    });
  });

  test('a send asks projects once however many items the body names: its statements do not grow with the references', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const statementsOfASendReferring = async (count: number): Promise<number> => {
        const items: string[] = [];
        for (let index = 0; index < count; index += 1)
          items.push(await anItem(db, room.workspaceId, NOW));
        const meter = countStatements(db);
        await send(
          meter.db,
          ada.context,
          messageId(NOW),
          items.map((item) => ref(item, 'K-1')).join(' '),
          projectsPorts(meter.db),
        );
        return meter.count();
      };
      const one = await statementsOfASendReferring(1);
      expect([
        one,
        await statementsOfASendReferring(10),
        await statementsOfASendReferring(ITEM_REFERENCES_PER_TEXT_MAX),
      ]).toEqual([one, one, one]);
    });
  });

  test('one item of another workspace among visible ones refuses the whole body, and nothing is written', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const elsewhere = await aRoom(db, ['bob']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const own = await anItem(db, room.workspaceId, NOW);
      const foreign = await anItem(db, elsewhere.workspaceId, NOW);
      const id = messageId(NOW);
      expect(
        await attempt(
          db,
          async () => await send(db, ada.context, id, `${ref(own, 'A-1')} ${ref(foreign, 'B-1')}`),
        ),
      ).toBe('VALIDATION_FAILED');
      expect(await indexed(db, id)).toEqual([]);
    });
  });

  test('a deleted message keeps no reference', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const item = await anItem(db, room.workspaceId, NOW);
      const id = messageId(NOW);
      await send(db, ada.context, id, ref(item, 'A-1'));
      expect(await indexed(db, id)).toEqual([item]);
      await removeMessage(db, clock, ada.userId, id);
      expect(await indexed(db, id)).toEqual([]);
    });
  });
});
