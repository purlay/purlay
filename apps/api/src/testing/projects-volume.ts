/**
 * Projects at the sizes the budgets name (design §6.23): a typical project of 300 items and a large one of 5 000, the
 * per-project cap (D-366), over three levels — stages, their tasks, the tasks' sub-tasks — made by SQL in one statement, never
 * through requests, so a file builds its world in a moment and a test changes only its own rows.
 *
 * Every invariant of the service holds in the world: a stage holds tasks and is open; a task is done only when every sub-task
 * under it is; a done item carries its finishing moment; depths and parents' depths agree. Titles are Turkish and English, with
 * dotted and dotless letters, so a sort or a find over them reads real words.
 */
import { sql, type Executor } from '@purlay/db';
import { aUniqueSlug, aUserRow } from './users';

/** How a world is cut: stages, tasks under each, sub-tasks under each task. */
export interface WorldShape {
  readonly stages: number;
  readonly tasks: number;
  readonly subTasks: number;
}

/** 6 + 42 + 252 = 300 items, and 8 + 384 + 4 608 = 5 000. */
export const PROJECT_WORLDS = {
  typical: { stages: 6, tasks: 7, subTasks: 6 },
  large: { stages: 8, tasks: 48, subTasks: 12 },
} as const satisfies Record<string, WorldShape>;

/** How many items a shape makes. */
export const itemsOf = (shape: WorldShape): number =>
  shape.stages + shape.stages * shape.tasks + shape.stages * shape.tasks * shape.subTasks;

export interface ProjectWorld {
  readonly workspaceId: string;
  /** The workspace's owner, the project's lead and the maker of every item. */
  readonly ownerId: string;
  readonly projectId: string;
  readonly types: { readonly stage: string; readonly task: string };
  readonly statuses: { readonly toDo: string; readonly doing: string; readonly done: string };
  readonly items: number;
}

/** Where a world's days count from; every due date is an offset from it. */
export const VOLUME_DAY_ZERO = '2026-12-01';

/**
 * A workspace with its owner and one project of `shape`, every item in it made in one statement. `into` names a workspace
 * already made (its owner is then `owner`), so two projects can share one, as the per-workspace caps need; its `people`, when
 * given, are who the items are assigned to and last changed by, in turn (the preview's names on rows), else the owner alone.
 */
export const aProjectWorld = async (
  executor: Executor,
  shape: WorldShape,
  into?: {
    readonly workspaceId: string;
    readonly ownerId: string;
    readonly people?: readonly string[];
  },
): Promise<ProjectWorld> => {
  let workspaceId = into?.workspaceId;
  let ownerId = into?.ownerId;
  if (workspaceId === undefined || ownerId === undefined) {
    const owner = await aUserRow(executor, 'volume');
    ownerId = owner.userId;
    const workspace = await executor
      .insertInto('workspaces')
      .values({ name: 'Hacim', slug: aUniqueSlug('volume') })
      .returning('id')
      .executeTakeFirstOrThrow();
    workspaceId = workspace.id;
    await executor
      .insertInto('workspace_members')
      .values({ workspace_id: workspaceId, user_id: ownerId, role: 'owner' })
      .execute();
  }
  const people = into?.people ?? [ownerId];
  const madeId = crypto.randomUUID();
  const project = await executor
    .insertInto('projects')
    .values({
      id: madeId,
      workspace_id: workspaceId,
      name: 'Büyük proje — İş akışı',
      // One a second project of the workspace does not hold; its items are numbered 1 to n below, in the order they were made.
      key: `V${madeId.slice(-9).toUpperCase()}`,
      last_item_number: itemsOf(shape),
      lead_id: ownerId,
      created_by: ownerId,
      template_name: 'Staged delivery',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const projectId = project.id;
  const [stage, task] = (
    await executor
      .insertInto('project_types')
      .values([
        {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          project_id: projectId,
          name: 'Aşama',
          position: 0,
          glyph: 'stage',
          contains: true,
        },
        {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          project_id: projectId,
          name: 'Task',
          position: 1,
          glyph: 'task',
          contains: false,
        },
      ])
      .returning('id')
      .execute()
  ).map((row) => row.id);
  const [toDo, doing, done] = (
    await executor
      .insertInto('project_statuses')
      .values([
        {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          project_id: projectId,
          name: 'Yapılacak',
          position: 0,
          category: 'open',
          tone: 'neutral',
          glyph: 'dashed',
        },
        {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          project_id: projectId,
          name: 'In progress',
          position: 1,
          category: 'open',
          tone: 'blue',
          glyph: 'half',
        },
        {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          project_id: projectId,
          name: 'Bitti',
          position: 2,
          category: 'done',
          tone: 'green',
          glyph: 'check',
        },
      ])
      .returning('id')
      .execute()
  ).map((row) => row.id);
  if (stage === undefined || task === undefined) throw new Error('the world has no types');
  if (toDo === undefined || doing === undefined || done === undefined)
    throw new Error('the world has no statuses');

  // Ids from the project's own, so a parent is named by arithmetic: the item's number in the last twelve hex digits.
  const prefix = projectId.slice(0, 24);
  const id = (n: string): ReturnType<typeof sql> =>
    sql`(${prefix} || lpad(to_hex(${sql.raw(n)}), 12, '0'))::uuid`;
  // Whole numbers of a shape this file defines, written into the statement as literals so the arithmetic is typed.
  const { stages, tasks, subTasks } = shape;
  // Stage s is item s (1..stages); task t of stage s is item stages + (s-1)*tasks + t; sub-task u of that task follows all
  // tasks. A task whose number is a multiple of five is done with every sub-task under it; one sub-task in three of the
  // others is done too, so a board's columns all hold cards.
  await sql`
    with stage_rows as (
      select s, null::int as parent, 1 as depth, null::int as parent_depth, s as n,
             false as done, s * 14 as due_offset,
             'Aşama ' || s || case s % 3 when 0 then ' — Onay' when 1 then ' — Plan' else ' — Delivery' end as title
      from generate_series(1, ${sql.lit(stages)}) as s
    ), task_rows as (
      select s, s as parent, 2 as depth, 1 as parent_depth,
             ${sql.lit(stages)} + (s - 1) * ${sql.lit(tasks)} + t as n,
             ((s - 1) * ${sql.lit(tasks)} + t) % 5 = 0 as done,
             s * 14 - (t % 7) as due_offset,
             case t % 4 when 0 then 'İş ' || t when 1 then 'ışık testi ' || t when 2 then 'Iğdır kurulumu ' || t
                        else 'Review ' || t end as title
      from generate_series(1, ${sql.lit(stages)}) as s, generate_series(1, ${sql.lit(tasks)}) as t
    ), sub_rows as (
      select ${sql.lit(stages)} + (s - 1) * ${sql.lit(tasks)} + t as parent, 3 as depth, 2 as parent_depth,
             ${sql.lit(stages)} + ${sql.lit(stages)} * ${sql.lit(tasks)} + ((s - 1) * ${sql.lit(tasks)} + t - 1) * ${sql.lit(subTasks)} + u as n,
             ((s - 1) * ${sql.lit(tasks)} + t) % 5 = 0 or u % 3 = 0 as done,
             s * 14 - (t % 7) - (u % 3) as due_offset,
             case u % 3 when 0 then 'Alt iş ' || u when 1 then 'Check ' || u else 'Şema ' || u end as title
      from generate_series(1, ${sql.lit(stages)}) as s, generate_series(1, ${sql.lit(tasks)}) as t,
           generate_series(1, ${sql.lit(subTasks)}) as u
    ), rows as (
      select parent, depth, parent_depth, n, done, due_offset, title from stage_rows
      union all select parent, depth, parent_depth, n, done, due_offset, title from task_rows
      union all select parent, depth, parent_depth, n, done, due_offset, title from sub_rows
    )
    insert into work_items (id, workspace_id, title, state, created_by, assignee_id, project_id, type_id, status_id,
                            parent_id, depth, parent_depth, due_on, completed_at, created_at, updated_at, updated_by,
                            number, priority, rank)
    select ${id('n')}, ${workspaceId}, title,
           (case when done then 'done' else 'open' end)::work_item_state,
           ${ownerId}, case when n % 2 = 0 then (${people}::uuid[])[1 + (n / 2) % ${people.length}] end, ${projectId},
           case when depth = 1 then ${stage}::uuid else ${task}::uuid end,
           case when done then ${done}::uuid when n % 4 = 0 then ${doing}::uuid else ${toDo}::uuid end,
           case when parent is null then null else ${id('parent')} end,
           depth, parent_depth, ${VOLUME_DAY_ZERO}::date + due_offset,
           case when done then timestamptz '2026-11-20T09:00:00Z' end,
           timestamptz '2026-11-01T09:00:00Z' + n * interval '1 second',
           timestamptz '2026-11-01T09:00:00Z' + n * interval '1 second',
           (${people}::uuid[])[1 + n % ${people.length}], n,
           (array['none', 'low', 'medium', 'high', 'urgent'])[1 + n % 5]::work_item_priority,
           -- Each set in the order it was numbered: a key of four hexadecimal digits, a digit after it so none ends on zero.
           lpad(to_hex(n), 4, '0') || 'V'
    from rows`.execute(executor);
  return {
    workspaceId,
    ownerId,
    projectId,
    types: { stage, task },
    statuses: { toDo, doing, done },
    items: itemsOf(shape),
  };
};

/**
 * A layered, diamond-shaped wait graph over `worlds` (design §6.23's link-write line): each world one layer, in the order given;
 * every item of a layer blocks two or three items of the next, and every item of the next is blocked by two or three of the one
 * before, so paths fork and meet again. Only forward between layers, never within one, so the graph has no cycle whatever the
 * parents. Exactly `links` rows, in one statement; each item's own links stay far under `WORK_ITEM_LINKS_PER_ITEM_MAX`.
 */
export const aLinkGraph = async (
  executor: Executor,
  worlds: readonly ProjectWorld[],
  links: number,
): Promise<void> => {
  const [first] = worlds;
  if (first === undefined || worlds.length < 2) throw new Error('a graph needs two layers');
  const perLayer = first.items;
  if (worlds.some((world) => world.items !== perLayer || world.workspaceId !== first.workspaceId))
    throw new Error('the layers are worlds of one shape in one workspace');
  const fanOut = Math.ceil(links / ((worlds.length - 1) * perLayer));
  const projects = worlds.map((world) => world.projectId);
  // The k-th item of a layer blocks the next layer's (7k + 1237j) mod n for each j: 7 is prime to n's twos and fives, so each j
  // is a bijection and two js give every item two blockers. Rows are taken j by j, spread over every layer.
  await sql`
    with placed as (
      select id, array_position(${projects}::uuid[], project_id) - 1 as layer,
             row_number() over (partition by project_id order by number) - 1 as at
      from work_items where project_id = any(${projects}::uuid[])
    ), edges as (
      select source.id as source_id, target.id as target_id, j, source.at, source.layer
      from placed as source
      cross join generate_series(0, ${sql.lit(fanOut - 1)}) as j
      join placed as target
        on target.layer = source.layer + 1
       and target.at = (source.at * 7 + j * 1237) % ${sql.lit(perLayer)}
    )
    insert into work_item_links (id, workspace_id, kind, source_id, target_id, created_by)
    select gen_random_uuid(), ${first.workspaceId}, 'blocks', source_id, target_id, ${first.ownerId}
    from edges order by j, at, layer limit ${sql.lit(links)}`.execute(executor);
};

/**
 * A project's labels at volume (D-439): `labels` of them, every item wearing `perItem` in turn, so the snapshot names a full
 * palette and every item's refs. Two statements, whatever the world's size.
 */
export const aLabelSet = async (
  executor: Executor,
  world: ProjectWorld,
  labels: number,
  perItem: number,
): Promise<void> => {
  await sql`
    insert into project_labels (id, workspace_id, project_id, name, name_key, tone, position, created_by)
    select gen_random_uuid(), ${world.workspaceId}, ${world.projectId}, 'Etiket ' || n, 'etiket ' || n,
           (array['neutral', 'blue', 'violet', 'teal', 'green', 'amber', 'red', 'pink'])[n % 8 + 1], n, ${world.ownerId}
    from generate_series(0, ${sql.lit(labels - 1)}) as n`.execute(executor);
  await sql`
    with placed as (
      select id, row_number() over (order by number) - 1 as at from work_items where project_id = ${world.projectId}
    ), palette as (
      select id, position from project_labels where project_id = ${world.projectId}
    )
    insert into work_item_labels (workspace_id, project_id, work_item_id, label_id, position)
    select ${world.workspaceId}, ${world.projectId}, placed.id, palette.id, j
    from placed
    cross join generate_series(0, ${sql.lit(perItem - 1)}) as j
    join palette on palette.position = (placed.at + j * 7) % ${sql.lit(labels)}`.execute(executor);
};

/** The options of each select and multi-select field at volume; a multi-select item ticks `MULTI_TICKED` of them. */
const FIELD_OPTIONS_AT_VOLUME = 8;
const MULTI_TICKED = 3;
/**
 * The words a text value is made of, Turkish and English, dotted and dotless. Each word of a value is drawn by a hash of its item,
 * its field and its place, and every value carries its item's number, so no two values are one slice of a cycle and gzip finds
 * only the repeats real notes have: the size measured is a real one's.
 */
const VALUE_WORDS = [
  'müşteri',
  'sözleşme',
  'teklif',
  'İstanbul',
  'Iğdır',
  'ödeme',
  'onay',
  'review',
  'contract',
  'renewal',
  'quarterly',
  'bütçe',
  'şube',
  'çağrı',
  'görüşme',
  'invoice',
  'delivery',
  'kapsam',
  'ılık',
  'İzmir',
  'notes',
  'yenileme',
  'hukuk',
  'pricing',
  'tedarikçi',
  'fatura',
  'kargo',
  'iade',
  'garanti',
  'Ankara',
  'Eskişehir',
  'Diyarbakır',
  'Çanakkale',
  'Muğla',
  'vendor',
  'shipment',
  'refund',
  'warranty',
  'deadline',
  'milestone',
  'approval',
  'budget',
  'forecast',
  'onboarding',
  'eğitim',
  'toplantı',
  'sunum',
  'rapor',
  'özet',
  'ılımlı',
  'şartname',
  'ihale',
  'denetim',
  'uyum',
  'risk',
  'escalation',
  'handover',
  'backlog',
  'sprint',
  'release',
  'müşteri-temsilcisi',
  'satın-alma',
  'yönetim-kurulu',
  'call',
];

/** A project's own fields at volume (D-457): eight of mixed kinds, every item holding a value in each, texts of about forty. */
export const VOLUME_FIELDS = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'person',
  'checkbox',
  'url',
] as const;
export const VOLUME_TEXT_LENGTH = 40;

/**
 * A project's own fields at volume (D-457): one field of each kind in `kinds`, in that order, each select and multi-select with
 * its options, and every item holding a value in every field: a text and a link of up to `textLength` characters made of words,
 * an address, a currency amount, a day, the owner, a tick, one option or three. Four statements, whatever the world's size.
 */
export const aFieldSet = async (
  executor: Executor,
  world: ProjectWorld,
  kinds: readonly string[],
  textLength: number,
): Promise<void> => {
  await sql`
    insert into project_fields (id, workspace_id, project_id, name, name_key, kind, number_format, currency, decimals, position,
                                created_by)
    select gen_random_uuid(), ${world.workspaceId}, ${world.projectId}, 'Alan ' || place, 'alan ' || place, kind,
           case when kind = 'number' then 'currency' end, case when kind = 'number' then 'TRY' end,
           case when kind = 'number' then 2 end, place - 1, ${world.ownerId}
    from unnest(${kinds}::text[]) with ordinality as given (kind, place)`.execute(executor);
  await sql`
    insert into project_field_options (id, workspace_id, field_id, kind, name, name_key, tone, position)
    select gen_random_uuid(), ${world.workspaceId}, field.id, field.kind, 'Seçenek ' || o, 'seçenek ' || o,
           (array['neutral', 'blue', 'violet', 'teal', 'green', 'amber', 'red', 'pink'])[o % 8 + 1], o
    from project_fields as field
    cross join generate_series(0, ${sql.lit(FIELD_OPTIONS_AT_VOLUME - 1)}) as o
    where field.project_id = ${world.projectId} and field.kind in ('select', 'multi_select')`.execute(
    executor,
  );
  await sql`
    with placed as (
      select id, row_number() over (order by number) - 1 as at from work_items where project_id = ${world.projectId}
    ), words as (
      select ${VALUE_WORDS}::text[] as w
    ), said as (
      select placed.id, placed.at, field.id as field_id, field.kind, field.position,
             (select string_agg(
                       w[(hashint8extended(placed.at * 10000 + field.position * 100 + k, 0) & 2147483647) % cardinality(w) + 1],
                       ' ')
              from generate_series(0, 60) as k) as sentence
      from placed
      cross join project_fields as field
      cross join words
      where field.project_id = ${world.projectId} and field.kind not in ('select', 'multi_select')
    )
    insert into work_item_field_values (workspace_id, project_id, work_item_id, field_id, kind, text_value, number_value,
                                        date_value, user_id)
    select ${world.workspaceId}, ${world.projectId}, id, field_id, kind,
           case kind
             when 'text' then rtrim(left('#' || at || ' ' || sentence, ${sql.lit(textLength)}))
             when 'url' then
               rtrim(left('https://ornek.com.tr/is/' || at || '/' || replace(sentence, ' ', '-'), ${sql.lit(textLength)}), '-')
             when 'email' then 'kisi.' || at || '@ornek.com.tr'
           end,
           case when kind = 'number' then ((at * 7919 + position * 104729) % 10000000) / 100.0 end,
           case when kind = 'date' then ${VOLUME_DAY_ZERO}::date + ((at + position) % 365)::int end,
           case when kind = 'person' then ${world.ownerId}::uuid end
    from said`.execute(executor);
  await sql`
    with placed as (
      select id, row_number() over (order by number) - 1 as at from work_items where project_id = ${world.projectId}
    )
    insert into work_item_field_choices (workspace_id, project_id, work_item_id, field_id, kind, option_id, position)
    select ${world.workspaceId}, ${world.projectId}, placed.id, field.id, field.kind, option.id, j
    from placed
    cross join project_fields as field
    cross join generate_series(0, case when field.kind = 'select' then 0 else ${sql.lit(MULTI_TICKED - 1)} end) as j
    join project_field_options as option
      on option.field_id = field.id
     and option.position = (placed.at + j * 3 + field.position) % ${sql.lit(FIELD_OPTIONS_AT_VOLUME)}
    where field.project_id = ${world.projectId} and field.kind in ('select', 'multi_select')`.execute(
    executor,
  );
};
