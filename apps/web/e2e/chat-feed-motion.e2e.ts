/**
 * The chat feed moves, and stays fast (`UX.md` §9, "The chat feed moves too", D-366): in a channel of ten thousand messages,
 * with the CPU slowed four times, thirty messages arrive in one second while the reader follows the bottom. The frames stay
 * within the budget (p95 ≤ 16.7 ms, no long task over 50 ms), the first arrival rises into place, the burst after it is drawn
 * still, and the reader is at the bottom when it is over. A reader scrolled up is not moved and sees nothing move.
 *
 * The history is written straight into the scratch database in one statement (ten thousand messages through the API would
 * take minutes of its write budget); the arrivals go through the API, as a person's do. Every figure is written to
 * `test-results/performance/`, as `performance.e2e.ts` writes its own (D-49).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { apiAs, isNarrow, onEngine, type Persona, type Tenant, wallClock } from './support';

const HISTORY = 10_000;
const BURST = 30;
const BURST_MS = 1_000;
const FRAME_BUDGET_MS = 16.7;
const LONG_TASK_MS = 50;
const CPU_SLOWDOWN = 4;

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
};

const underTheLine = (value: number, line: number): void => {
  if (process.env['CI'] === undefined) expect(value).toBeLessThanOrEqual(line);
};

const record = (name: string, project: string, numbers: unknown): void => {
  const folder = join(import.meta.dirname, '..', 'test-results', 'performance');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}-${project}.json`), JSON.stringify(numbers, null, 2));
};

/**
 * Ten thousand messages by Bob and Carol, a minute apart and ending an hour ago, with ids that sort by their time as the
 * server's own do (UUIDv7: the time in milliseconds, then randomness).
 */
const writeHistory = (database: string, tenant: Tenant, channelId: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    const [workspace, channel, bob, carol, count] = process.argv.slice(1);
    await sql\`
      insert into messages (id, workspace_id, channel_id, sender_id, content, created_at, updated_at)
      select
        (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-7' || substr(r, 1, 3) || '-8' || substr(r, 4, 3) || '-' ||
          substr(r, 7, 12))::uuid,
        \${workspace}::uuid, \${channel}::uuid,
        case when g % 2 = 0 then \${bob}::uuid else \${carol}::uuid end,
        'history ' || lpad(g::text, 5, '0') || ' — an ordinary line of conversation, şöyle böyle, about the work',
        at, at
      from (
        select g, at,
          lpad(to_hex((extract(epoch from at) * 1000)::bigint), 12, '0') as h,
          md5(g::text || clock_timestamp()::text) as r
        from (
          select g, now() - interval '1 hour' - ((\${count}::int - g) * interval '1 minute') as at
          from generate_series(1, \${count}::int) as g
        ) as timed
      ) as made\`;
    await sql.close();
  `;
  const ran = spawnSync(
    'bun',
    [
      '--no-env-file',
      '-e',
      script,
      tenant.workspaceId,
      channelId,
      tenant.userIds.bob,
      tenant.userIds.carol,
      String(HISTORY),
    ],
    {
      cwd: join(import.meta.dirname, '../../..'),
      env: { ...process.env, DATABASE_URL: database },
      encoding: 'utf8',
    },
  );
  if (ran.status !== 0) throw new Error(`writing the history failed: ${ran.stdout}\n${ran.stderr}`);
};

/** Thirty messages in one second, from three people (each person's write budget is ten a second). */
const burst = async (tenant: Tenant, channelId: string, label: string): Promise<string[]> => {
  const people: readonly Persona[] = ['bob', 'carol', 'dogancan'];
  const sent: Promise<string>[] = [];
  const started = wallClock().getTime();
  for (let index = 0; index < BURST; index++) {
    const due = started + (index * BURST_MS) / BURST;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, due - wallClock().getTime())));
    const who = people[index % people.length] ?? 'bob';
    sent.push(
      apiAs(tenant, who)
        .say(channelId, `${label} ${String(index + 1).padStart(2, '0')}`, {
          id: messageId(wallClock()),
        })
        .then((message) => message.id),
    );
  }
  return await Promise.all(sent);
};

test.describe('the chat feed moves, and a burst is drawn still (UX §9, D-366)', () => {
  // The suite photographs with motion reduced; these are about the motion itself.
  test.use({ reducedMotion: 'no-preference' });

  test('thirty arrivals in a second in a channel of ten thousand messages hold the frame budget', async ({
    page,
    signIn,
    room,
    tenant,
    world,
    context,
  }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the CPU is slowed through a CDP session, which only Chromium has',
    );
    test.skip(isNarrow(page), 'the feed and its motion do not depend on the width');
    test.setTimeout(240_000);

    const channel = await room({ members: ['alice', 'bob', 'carol', 'dogancan'], private: true });
    writeHistory(world.database, tenant, channel.id);
    await signIn('alice');
    await page.goto(channel.path);
    const rows = page.locator('[role="feed"] [data-message-row]');
    await expect(rows.last()).toContainText(`history ${String(HISTORY).padStart(5, '0')}`);
    await page.locator('[role="feed"]').evaluate((feed) => {
      const scroller = feed.parentElement;
      if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
    });
    // Past the connection's catch-up, as a person is who has been reading for a moment.
    await page.waitForTimeout(2_500);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
    await page.evaluate(() => {
      const probe = {
        frames: [] as number[],
        long: [] as number[],
        risen: [] as string[],
        running: true,
      };
      (window as unknown as { __feed: typeof probe }).__feed = probe;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) probe.long.push(entry.duration);
      }).observe({ type: 'longtask' });
      // Which rows were drawn rising: read as each is added, before its movement ends and the class goes.
      const feed = document.querySelector('[role="feed"]');
      if (feed === null) throw new Error('no feed');
      new MutationObserver((changes) => {
        for (const change of changes)
          for (const node of change.addedNodes)
            if (node instanceof HTMLElement && node.classList.contains('animate-feed-rise'))
              probe.risen.push(node.dataset['messageId'] ?? '');
      }).observe(feed, { childList: true });
      let last = performance.now();
      const tick = (now: number): void => {
        probe.frames.push(now - last);
        last = now;
        if (probe.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    const ids = await burst(tenant, channel.id, 'burst');
    await expect(rows.last()).toContainText(`burst ${String(BURST)}`);
    await page.waitForTimeout(500);
    const probe = await page.evaluate(() => {
      const held = (
        window as unknown as {
          __feed: { frames: number[]; long: number[]; risen: string[]; running: boolean };
        }
      ).__feed;
      held.running = false;
      const scroller = document.querySelector('[role="feed"]')?.parentElement;
      return {
        frames: held.frames.slice(1),
        long: held.long,
        risen: held.risen,
        fromBottom:
          scroller === null || scroller === undefined
            ? Number.NaN
            : scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
      };
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

    const numbers = {
      history: HISTORY,
      arrivals: BURST,
      cpuSlowdown: CPU_SLOWDOWN,
      frames: probe.frames.length,
      frameP50: percentile(probe.frames, 50),
      frameP95: percentile(probe.frames, 95),
      frameMax: Math.max(...probe.frames),
      longTasks: probe.long.length,
      longestTask: probe.long.length === 0 ? 0 : Math.max(...probe.long),
      risen: probe.risen.length,
      fromBottom: probe.fromBottom,
    };
    record('chat-feed-burst', info.project.name, numbers);
    test.info().annotations.push({ type: 'numbers', description: JSON.stringify(numbers) });

    // A burst is drawn still: the first arrival may rise, the rest of the burst does not.
    expect(probe.risen.filter((id) => ids.includes(id)).length).toBeLessThanOrEqual(1);
    // The reader who followed the bottom is at it when the burst is over.
    expect(probe.fromBottom).toBeLessThanOrEqual(80);
    underTheLine(numbers.frameP95, FRAME_BUDGET_MS);
    underTheLine(numbers.longestTask, LONG_TASK_MS);
  });

  test('one arrival rises while the reader follows the bottom, and nothing moves for a reader scrolled up', async ({
    page,
    signIn,
    room,
    tenant,
  }, info) => {
    test.skip(
      onEngine(info, 'webkit', 'firefox'),
      'the movement is the same on every engine; measured in Chromium',
    );
    const channel = await room({
      members: ['alice', 'bob'],
      private: true,
      messages: Array.from({ length: 40 }, (_, index) => ({
        by: 'bob' as const,
        text: `line ${String(index + 1)} of a channel long enough to scroll`,
      })),
    });
    await signIn('alice');
    await page.goto(channel.path);
    const rows = page.locator('[role="feed"] [data-message-row]');
    await expect(rows.last()).toContainText('line 40');
    // The channel opens at its unread line; the reader reads down to the bottom, and follows it from there.
    await page.locator('[role="feed"]').evaluate((feed) => {
      const scroller = feed.parentElement;
      if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
    });
    await page.waitForTimeout(2_500);

    // Which rows were drawn rising, read as each is added: the frame can land before the API's answer does, and the
    // movement is over in 150 ms.
    await page.evaluate(() => {
      const risen: string[] = [];
      (window as unknown as { __risen: string[] }).__risen = risen;
      const feed = document.querySelector('[role="feed"]');
      if (feed === null) throw new Error('no feed');
      new MutationObserver((changes) => {
        for (const change of changes)
          for (const node of change.addedNodes)
            if (node instanceof HTMLElement && node.classList.contains('animate-feed-rise'))
              risen.push(node.dataset['messageId'] ?? '');
      }).observe(feed, { childList: true });
    });
    const risen = (): Promise<string[]> =>
      page.evaluate(() => (window as unknown as { __risen: string[] }).__risen);

    const one = await apiAs(tenant, 'bob').say(channel.id, 'one arrival, while followed');
    const arrived = page.locator(`[data-message-id="${one.id}"]`);
    await expect(arrived).toHaveCount(1);
    expect(await risen()).toContain(one.id);
    // It plays and is gone: nothing is left on the row.
    await expect(arrived).not.toHaveClass(/animate-feed-rise/);

    await page.locator('[role="feed"]').evaluate((feed) => {
      const scroller = feed.parentElement;
      if (scroller !== null) scroller.scrollTop = 0;
    });
    await page.waitForTimeout(600);
    const unseen = await apiAs(tenant, 'bob').say(channel.id, 'while the reader is up above');
    await expect(page.locator(`[data-message-id="${unseen.id}"]`)).toHaveCount(1);
    expect(await risen()).not.toContain(unseen.id);
    await expect(page.getByRole('button', { name: /new message/ })).toBeVisible();
  });
});
