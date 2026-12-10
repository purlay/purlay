/**
 * The messages that mention an item, at volume (D-388): a channel of 20 000 messages, 500 of which refer to one item. A page of
 * "Mentioned in" is one statement by `idx_message_record_references_record`, newest first, with the reader's visibility
 * checked per row; the time is the median of five runs, printed beside its line.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback } from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { PAGE_LIMIT } from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { anItem, projectsPorts } from '../../../testing/item-references';
import { aRoom } from '../../../testing/rooms';
import { messageMentionsOf } from './mentions';

afterAll(closeIntegrationDatabase);

const NOW = new Date('2026-12-10T12:00:00Z');
const MESSAGES = 20_000;
const MENTIONS = 500;
const PAGE_BUDGET_MS = 50;
const RUNS = 5;

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

describe('integration: the messages that mention an item, at volume', () => {
  test(`a page of the ${String(MENTIONS)} messages of ${String(MESSAGES)} that mention an item`, async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ada', 'bob']);
      const ada = room.members['ada'];
      const bob = room.members['bob'];
      if (ada === undefined || bob === undefined) throw new Error('incomplete room');
      const item = await anItem(db, room.workspaceId, NOW);
      const content = `see ${itemReferenceMarkdown(item, 'WEB-1')}`;
      // Every 40th message refers to the item; the rest are words.
      await sql`
        insert into messages (id, workspace_id, channel_id, sender_id, content, created_at)
        select uuidv7(-make_interval(secs => ${MESSAGES} - n)), ${room.workspaceId}::uuid,
               ${room.channelId}::uuid, ${ada.userId}::uuid,
               case when n % ${MESSAGES / MENTIONS} = 0 then ${content} else 'just words ' || n end,
               ${NOW}::timestamptz - make_interval(secs => ${MESSAGES} - n)
        from generate_series(1, ${MESSAGES}) as n`.execute(db);
      await sql`
        insert into message_record_references (message_id, workspace_id, channel_id, module, record_type, record_id)
        select id, workspace_id, channel_id, 'projects', 'work_item', ${item}::uuid
        from messages where channel_id = ${room.channelId}::uuid and content = ${content}`.execute(
        db,
      );
      await sql`analyze messages`.execute(db);
      await sql`analyze message_record_references`.execute(db);
      const context = await requireWorkspaceMembership(db, bob.userId, room.workspaceId);
      const ports = projectsPorts(db);
      const query = { module: 'projects', type: 'work_item', id: item, limit: PAGE_LIMIT.default };
      const times: number[] = [];
      for (let run = 0; run < RUNS; run += 1) {
        const started = performance.now();
        await messageMentionsOf(db, ports, context, query);
        times.push(performance.now() - started);
      }
      const seen: string[] = [];
      const started = performance.now();
      let before: string | null | undefined;
      do {
        const page = await messageMentionsOf(db, ports, context, {
          ...query,
          ...(before === undefined || before === null ? {} : { before }),
        });
        seen.push(...page.data.map((line) => line.messageId));
        before = page.nextCursor;
      } while (before !== null);
      const walk = performance.now() - started;
      expect(seen).toHaveLength(MENTIONS);
      expect(new Set(seen).size).toBe(MENTIONS);
      process.stdout.write(
        `record mentions: ${String(MENTIONS)} of ${String(MESSAGES)} messages, first page median ${median(times).toFixed(1)} ms, all ${String(MENTIONS / PAGE_LIMIT.default)} pages ${walk.toFixed(1)} ms\n`,
      );
      expect(median(times)).toBeLessThan(PAGE_BUDGET_MS);
    });
  }, 120_000);
});
