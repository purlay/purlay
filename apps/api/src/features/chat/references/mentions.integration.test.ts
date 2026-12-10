/**
 * The messages that mention a work item, for its "Mentioned in" (D-388): only messages the reader may read now, of an item the
 * reader may see now. An item they may not see is the one `404`, so the list never says that an item they cannot see exists.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { MESSAGE_MENTION_EXCERPT_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { noPorts } from '../../../platform/ports/module-ports';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { aRoom } from '../../../testing/rooms';
import { attempt } from '../../../testing/attempt';
import { anItem, projectsPorts } from '../../../testing/item-references';
import { sendMessage } from '../messages/messages';
import { removeMessage } from '../messages/delete';
import { messageMentionsOf } from './mentions';

afterAll(closeIntegrationDatabase);
const NOW = new Date('2026-12-10T12:00:00Z');
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);

const mentionsAs = async (
  db: Executor,
  userId: string,
  workspaceId: string,
  id: string,
  extra: { readonly before?: string; readonly limit?: number } = {},
): Promise<{ readonly ids: readonly string[]; readonly nextCursor: string | null }> => {
  const context = await requireWorkspaceMembership(db, userId, workspaceId);
  const page = await messageMentionsOf(db, projectsPorts(db), context, {
    module: 'projects',
    type: 'work_item',
    id,
    ...extra,
  });
  return { ids: page.data.map((mention) => mention.messageId), nextCursor: page.nextCursor };
};

describe('integration: the messages that mention an item', () => {
  test('newest first, with the channel, the sender and the words as a line reads them', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada', 'bob']);
      const ada = room.members['ada'];
      const bob = room.members['bob'];
      if (ada === undefined || bob === undefined) throw new Error('incomplete room');
      const item = await anItem(db, room.workspaceId, NOW);
      const first = messageId(at(1));
      const second = messageId(at(2));
      await sendMessage(
        db,
        fixedClock(at(1)),
        ada.context,
        { id: first, content: `**see** ${itemReferenceMarkdown(item, 'WEB-1')}` },
        undefined,
        undefined,
        projectsPorts(db),
      );
      await sendMessage(
        db,
        fixedClock(at(2)),
        ada.context,
        { id: second, content: `${'long '.repeat(100)}${itemReferenceMarkdown(item, 'WEB-1')}` },
        undefined,
        undefined,
        projectsPorts(db),
      );
      const context = await requireWorkspaceMembership(db, bob.userId, room.workspaceId);
      const page = await messageMentionsOf(db, projectsPorts(db), context, {
        module: 'projects',
        type: 'work_item',
        id: item,
      });
      expect(page.data.map((mention) => mention.messageId)).toEqual([second, first]);
      expect(page.data[1]).toMatchObject({
        channelId: room.channelId,
        parentId: null,
        sender: { id: ada.userId },
        sentAt: at(1).toISOString(),
        excerpt: 'see WEB-1',
      });
      expect(page.data[0]?.excerpt.length).toBeLessThanOrEqual(MESSAGE_MENTION_EXCERPT_MAX);
      expect(page.nextCursor).toBeNull();
    });
  });

  test('a page at a time, by the cursor', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada']);
      const ada = room.members['ada'];
      if (ada === undefined) throw new Error('no ada');
      const item = await anItem(db, room.workspaceId, NOW);
      const sent: string[] = [];
      for (let second = 1; second <= 5; second += 1) {
        const id = messageId(at(second));
        sent.push(id);
        await sendMessage(
          db,
          fixedClock(at(second)),
          ada.context,
          { id, content: itemReferenceMarkdown(item, 'WEB-1') },
          undefined,
          undefined,
          projectsPorts(db),
        );
      }
      const newest = [...sent].reverse();
      const first = await mentionsAs(db, ada.userId, room.workspaceId, item, { limit: 2 });
      expect(first.ids).toEqual(newest.slice(0, 2));
      const second = await mentionsAs(db, ada.userId, room.workspaceId, item, {
        limit: 2,
        before: first.nextCursor ?? '',
      });
      expect(second.ids).toEqual(newest.slice(2, 4));
      const last = await mentionsAs(db, ada.userId, room.workspaceId, item, {
        limit: 2,
        before: second.nextCursor ?? '',
      });
      expect(last).toEqual({ ids: newest.slice(4), nextCursor: null });
    });
  });

  test('leaves out a private channel the reader is not in, a deleted message, one the reader hid, and one before a guest’s history', async () => {
    await withRollback(async (db) => {
      const open = await aRoom(db, ['ada', 'bob', 'gus']);
      const ada = open.members['ada'];
      const bob = open.members['bob'];
      const gus = open.members['gus'];
      if (ada === undefined || bob === undefined || gus === undefined)
        throw new Error('incomplete room');
      const item = await anItem(db, open.workspaceId, NOW);
      const say = async (context: typeof ada.context, seconds: number): Promise<string> => {
        const id = messageId(at(seconds));
        await sendMessage(
          db,
          fixedClock(at(seconds)),
          context,
          { id, content: itemReferenceMarkdown(item, 'WEB-1') },
          undefined,
          undefined,
          projectsPorts(db),
        );
        return id;
      };
      // A private channel of ada's alone, in the same workspace.
      const secret = await db
        .insertInto('channels')
        .values({
          workspace_id: open.workspaceId,
          name: 'secret',
          type: 'private',
          created_by: ada.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('channel_members')
        .values({ channel_id: secret.id, user_id: ada.userId, joined_at: new Date(0) })
        .execute();
      const hidden = await say(ada.context, 1);
      const deleted = await say(ada.context, 2);
      const visible = await say(ada.context, 4);
      await say({ ...ada.context, channelId: secret.id, channelType: 'private' }, 3);
      await removeMessage(db, fixedClock(at(5)), ada.userId, deleted);
      await db
        .insertInto('hidden_messages')
        .values({
          user_id: bob.userId,
          message_id: hidden,
          workspace_id: open.workspaceId,
          channel_id: open.channelId,
          hidden_at: at(6),
        })
        .execute();
      expect((await mentionsAs(db, bob.userId, open.workspaceId, item)).ids).toEqual([visible]);
      // Gus is a guest let into chat and projects since second three: what came before is not his to read.
      await db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: at(3), guest_modules: ['chat', 'projects'] })
        .where('user_id', '=', gus.userId)
        .execute();
      expect((await mentionsAs(db, gus.userId, open.workspaceId, item)).ids).toEqual([visible]);
      // Ada, in both channels, reads the private one's too.
      expect((await mentionsAs(db, ada.userId, open.workspaceId, item)).ids).toHaveLength(3);
    });
  });

  test('an item the reader may not see is one 404: another workspace’s, a deleted one, a guest without projects, no projects', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada', 'gus']);
      const elsewhere = await aRoom(db, ['bob']);
      const ada = room.members['ada'];
      const gus = room.members['gus'];
      if (ada === undefined || gus === undefined) throw new Error('incomplete room');
      const foreign = await anItem(db, elsewhere.workspaceId, NOW);
      const deleted = await anItem(db, room.workspaceId, NOW);
      await db.deleteFrom('work_items').where('id', '=', deleted).execute();
      const mine = await anItem(db, room.workspaceId, NOW);
      for (const id of [foreign, deleted, messageId(NOW)])
        expect(
          await attempt(db, async () => await mentionsAs(db, ada.userId, room.workspaceId, id)),
        ).toBe('WORK_ITEM_NOT_FOUND');
      await db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: ['chat'] })
        .where('user_id', '=', gus.userId)
        .execute();
      expect(
        await attempt(db, async () => await mentionsAs(db, gus.userId, room.workspaceId, mine)),
      ).toBe('WORK_ITEM_NOT_FOUND');
      const context = await requireWorkspaceMembership(db, ada.userId, room.workspaceId);
      expect(
        await attempt(
          db,
          async () =>
            await messageMentionsOf(db, noPorts, context, {
              module: 'projects',
              type: 'work_item',
              id: mine,
            }),
        ),
      ).toBe('WORK_ITEM_NOT_FOUND');
    });
  });
});
