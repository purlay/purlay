-- purlay: large-table-ok: a project has at most twelve statuses, so the table is a few rows a project
-- projects/0014_projects_status_looks
--
-- What a status looks like (design §6.26): a tone from a small fixed palette and a glyph, the column headings, pills and icons
-- of a project's views. A project's own, copied from its template and a person's to change, as its name is. A project's
-- statuses are a handful of rows each, so this runs in the migrator's transaction: the columns, then every status given the
-- look the rule gives it, all or nothing.
--
--   * Tones: neutral, blue, violet, green, amber, red (`STATUS_TONES`); glyphs: a dashed ring (not started), a half (under
--     way), three quarters (nearly there), a check (finished) (`STATUS_GLYPHS`). The database holds a status to the lists, as
--     it holds a type's glyph (`project_types_glyph_known`).
--   * The rule (`statusLooks` in `packages/types/src/projects.ts`), by a status's place among its project's statuses of its
--     category: done is green with a check; the first open is neutral with a dashed ring; the last open, of three or more, is
--     violet at three quarters; any other open is blue at half. The defaults are the first open's, which a row written without
--     a look (a test's own) takes.

ALTER TABLE project_statuses
    ADD COLUMN tone TEXT NOT NULL DEFAULT 'neutral',
    ADD COLUMN glyph TEXT NOT NULL DEFAULT 'dashed',
    ADD CONSTRAINT project_statuses_tone_known
        CHECK (tone IN ('neutral', 'blue', 'violet', 'green', 'amber', 'red')),
    ADD CONSTRAINT project_statuses_glyph_known
        CHECK (glyph IN ('dashed', 'half', 'three_quarters', 'check'));

UPDATE project_statuses AS status
   SET tone = looked.tone, glyph = looked.glyph
  FROM (SELECT id,
               CASE WHEN category = 'done' THEN 'green'
                    WHEN place = 1 THEN 'neutral'
                    WHEN place = opens AND opens >= 3 THEN 'violet'
                    ELSE 'blue' END AS tone,
               CASE WHEN category = 'done' THEN 'check'
                    WHEN place = 1 THEN 'dashed'
                    WHEN place = opens AND opens >= 3 THEN 'three_quarters'
                    ELSE 'half' END AS glyph
          FROM (SELECT id, category,
                       row_number() OVER (PARTITION BY project_id, category ORDER BY position) AS place,
                       count(*) OVER (PARTITION BY project_id, category) AS opens
                  FROM project_statuses) AS placed) AS looked
 WHERE status.id = looked.id;
