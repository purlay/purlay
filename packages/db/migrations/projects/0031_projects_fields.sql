-- projects/0031_projects_fields
--
-- A project's own typed fields and the values its items hold in them (D-457). Four tables made in this release, so nothing is in
-- them yet and their indexes are built here in the migrator's transaction. No existing table is changed.
--
--   * `project_fields`: a project's field, a name of 1 to 40 characters unique in the project by `name_key` (the one folding of a
--     project's names, `savedViewNameKey`, as `project_labels`' of 0029), a `kind` fixed at making, and a place in the project's
--     order (one field a place, checked at the commit so a reorder may swap two). A number's format is three columns of its own,
--     held to the number kind: `number_format` (plain, percent, currency), `currency` (an ISO 4217 code, for currency only) and
--     `decimals` shown (0 to 4). At most `FIELDS_PER_PROJECT_MAX` a project, counted by the API under the project's row.
--     `created_by` outlives an account only as NULL; an erased account is soft-deleted, so it keeps naming it (D-256).
--   * `project_field_options`: the options of a select or multi-select field, a name unique in the field by `name_key`, a tone of
--     the eight a status has (`STATUS_TONES`) and a place in the field's order. At most `FIELD_OPTIONS_MAX` a field (the API's).
--     The row carries its field's `kind` and names the field by `(field_id, workspace_id, kind)`, so a field of another kind (a
--     text, a number) or of another workspace cannot have options.
--   * `work_item_field_values`: one row an item and a field for the kinds with one value. The row carries its field's `kind`, and
--     names the field by `(field_id, project_id, kind)`, so the CHECK below holds which column that kind fills and that it is
--     the only one: text, URL and e-mail in `text_value` (200, 500 and 254 characters at most), a number in `number_value`
--     (11 digits before the point and 4 after, what a JSON number carries back unchanged), a day in `date_value`, a person in
--     `user_id`; a checkbox's row is "ticked" and fills none. No row is no value.
--   * `work_item_field_choices`: the options an item ticks of a select or multi-select field, one row each in its order
--     (`position`), naming the field by kind as above and the option by `(option_id, field_id)`, so an option of another field
--     is unrepresentable. A select's only place is 0, so its item ticks one option at most.
--   * A value row names its item three ways, as an item's labels do (0029): by the item's workspace (`(id, workspace_id)` of
--     `0007`), by the item's project (`(id, project_id)` of `0004`) and by its field's project. A field of another project or
--     another workspace cannot hold this item's value, and an item cannot leave its project holding that project's values: a
--     move takes them off first, in its own transaction.
--   * Every key leads with a column an index leads with (the `0009` rule), so a cascade or a key's check never scans the table.
--     A key is written with the column that serves it first; PostgreSQL matches a key's referenced columns to a unique index as
--     a set, so `(project_id, workspace_id)` names `projects`' `(workspace_id, id)` of 0029.
--
-- Locks: every table is new, so only the keys that point at an existing table touch it: `SHARE ROW EXCLUSIVE` on `projects`,
-- `work_items` and `users` until the file commits. A make, change or delete of a project, an item or an account waits for the
-- milliseconds it takes, at most `lock_timeout`.
--
-- Undone by a later migration, never by editing this one. Undoing it DELETES EVERY FIELD, option and value: they go with their
-- tables, and nothing else holds them. Take an export first if they are to be kept.
--
--   DROP TABLE IF EXISTS work_item_field_choices;
--   DROP TABLE IF EXISTS work_item_field_values;
--   DROP TABLE IF EXISTS project_field_options;
--   DROP TABLE IF EXISTS project_fields;

SET LOCAL lock_timeout = '10s';

CREATE TABLE project_fields (
    id            UUID PRIMARY KEY,                      -- UUIDv7 made by the client: a repeated make names it
    workspace_id  UUID NOT NULL,
    project_id    UUID NOT NULL,
    name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    name_key      TEXT NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 160),
    kind          TEXT NOT NULL CHECK (kind IN ('text', 'number', 'date', 'select', 'multi_select', 'person', 'checkbox',
                      'url', 'email')),
    number_format TEXT CHECK (number_format IN ('plain', 'percent', 'currency')),
    currency      TEXT CHECK (currency ~ '^[A-Z]{3}$'),
    decimals      SMALLINT CHECK (decimals BETWEEN 0 AND 4),
    position      INTEGER NOT NULL CHECK (position >= 0),
    created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- A number has a format and its decimals; no other kind has either.
    CONSTRAINT project_fields_number_format CHECK ((kind = 'number') = (number_format IS NOT NULL)
        AND (kind = 'number') = (decimals IS NOT NULL)),
    -- A currency code with the currency format, and only with it.
    CONSTRAINT project_fields_currency CHECK ((number_format IS NOT DISTINCT FROM 'currency') = (currency IS NOT NULL)),
    CONSTRAINT project_fields_project_fkey
        FOREIGN KEY (project_id, workspace_id) REFERENCES projects(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT project_fields_name_key UNIQUE (project_id, name_key),
    -- What an option names its field by: the field, its workspace and its kind.
    CONSTRAINT project_fields_workspace_field_kind UNIQUE (workspace_id, id, kind),
    -- What a value names its field by: the field, its project and its kind.
    CONSTRAINT project_fields_project_field_kind UNIQUE (id, project_id, kind),
    CONSTRAINT project_fields_position UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_fields_created_by ON project_fields(created_by) WHERE created_by IS NOT NULL;

CREATE TABLE project_field_options (
    id           UUID PRIMARY KEY,                       -- UUIDv7 made by the client: a repeated make names it
    workspace_id UUID NOT NULL,
    field_id     UUID NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('select', 'multi_select')),
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    name_key     TEXT NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 160),
    tone         TEXT NOT NULL
        CHECK (tone IN ('neutral', 'blue', 'violet', 'teal', 'green', 'amber', 'red', 'pink')),
    position     INTEGER NOT NULL CHECK (position >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT project_field_options_field_fkey
        FOREIGN KEY (field_id, workspace_id, kind) REFERENCES project_fields(id, workspace_id, kind) ON DELETE CASCADE,
    CONSTRAINT project_field_options_name_key UNIQUE (field_id, name_key),
    -- What a choice names its option by: the option and its field.
    CONSTRAINT project_field_options_field_option UNIQUE (id, field_id),
    CONSTRAINT project_field_options_position UNIQUE (field_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_project_field_options_workspace ON project_field_options(workspace_id);

CREATE TABLE work_item_field_values (
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    work_item_id UUID NOT NULL,
    field_id     UUID NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('text', 'number', 'date', 'person', 'checkbox', 'url', 'email')),
    text_value   TEXT,
    number_value NUMERIC(15, 4),
    date_value   DATE,
    user_id      UUID REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (work_item_id, field_id),
    -- The column the kind fills, and no other: a checkbox's row fills none.
    CONSTRAINT work_item_field_values_by_kind CHECK (
        (CASE kind
            WHEN 'text' THEN char_length(text_value) BETWEEN 1 AND 200
            WHEN 'url' THEN char_length(text_value) BETWEEN 1 AND 500
            WHEN 'email' THEN char_length(text_value) BETWEEN 1 AND 254
            ELSE text_value IS NULL
        END) IS TRUE
        AND (kind = 'number') = (number_value IS NOT NULL)
        AND (kind = 'date') = (date_value IS NOT NULL)
        AND (kind = 'person') = (user_id IS NOT NULL)),
    CONSTRAINT work_item_field_values_item_fkey
        FOREIGN KEY (work_item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT work_item_field_values_item_project_fkey
        FOREIGN KEY (work_item_id, project_id) REFERENCES work_items(id, project_id) ON DELETE CASCADE,
    CONSTRAINT work_item_field_values_field_fkey
        FOREIGN KEY (field_id, project_id, kind) REFERENCES project_fields(id, project_id, kind) ON DELETE CASCADE
);
CREATE INDEX idx_work_item_field_values_field ON work_item_field_values(field_id);
CREATE INDEX idx_work_item_field_values_workspace ON work_item_field_values(workspace_id);
CREATE INDEX idx_work_item_field_values_user ON work_item_field_values(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE work_item_field_choices (
    workspace_id UUID NOT NULL,
    project_id   UUID NOT NULL,
    work_item_id UUID NOT NULL,
    field_id     UUID NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('select', 'multi_select')),
    option_id    UUID NOT NULL,
    position     SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 49),
    PRIMARY KEY (work_item_id, field_id, option_id),
    -- A select ticks one option: its only place is the first.
    CONSTRAINT work_item_field_choices_select_one CHECK (kind = 'multi_select' OR position = 0),
    CONSTRAINT work_item_field_choices_position UNIQUE (work_item_id, field_id, position),
    CONSTRAINT work_item_field_choices_item_fkey
        FOREIGN KEY (work_item_id, workspace_id) REFERENCES work_items(id, workspace_id) ON DELETE CASCADE,
    CONSTRAINT work_item_field_choices_item_project_fkey
        FOREIGN KEY (work_item_id, project_id) REFERENCES work_items(id, project_id) ON DELETE CASCADE,
    CONSTRAINT work_item_field_choices_field_fkey
        FOREIGN KEY (field_id, project_id, kind) REFERENCES project_fields(id, project_id, kind) ON DELETE CASCADE,
    CONSTRAINT work_item_field_choices_option_fkey
        FOREIGN KEY (option_id, field_id) REFERENCES project_field_options(id, field_id) ON DELETE CASCADE
);
CREATE INDEX idx_work_item_field_choices_field ON work_item_field_choices(field_id);
CREATE INDEX idx_work_item_field_choices_option ON work_item_field_choices(option_id);
CREATE INDEX idx_work_item_field_choices_workspace ON work_item_field_choices(workspace_id);
