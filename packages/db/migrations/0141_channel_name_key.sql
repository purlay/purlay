-- purlay: large-table-ok: one row a channel; 100 000 of them are held under one lock for well under a second (D-509, measured)
-- 0141_channel_name_key
--
-- Two channels of a workspace never have one name, whatever the letters (D-509, #2260). The index compared lower(name) in the
-- "C" collation, which lowers ASCII alone: `Özet` and `özet` were two names to it, and one to a person.
--
-- `purlay_channel_name_key` is the rule, and there is no other copy of it: the API asks the database whether a name is taken by
-- the same expression the index holds. It is `purlay_fold`'s folding (0043: every script's cases by ICU's root rules, the four
-- i's I ı İ i one letter) of the name composed (NFC, so ö and o + ¨ are one), with the Greek final ς as the σ it is.
--
-- A workspace may hold such a pair already. Neither is renamed and neither stops working: the oldest is held by the rule, and
-- each other one has its name in `kept_name`, which sets it beside the first in the index for as long as it is called exactly
-- that. Renamed, it is held by the rule like any channel; and nobody can take the name of either, since both are in the index.
--
-- In one transaction, so no pair can be made between the marking and the index. The index keeps its name: the release before
-- this one knows a refusal by it (`errors.ts`), and answers its 409.
--
-- Undone by a later migration, once no two live names differ in non-ASCII case alone or the new pairs are renamed: the index of
-- 0004 built again, then `ALTER TABLE channels DROP COLUMN kept_name; DROP FUNCTION purlay_channel_name_key(text)`.

CREATE FUNCTION purlay_channel_name_key(name text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN translate(purlay_fold(normalize(name, NFC)), 'ς', 'σ') COLLATE "C";

ALTER TABLE channels ADD COLUMN kept_name VARCHAR(64) COLLATE "C";

UPDATE channels
   SET kept_name = channels.name
  FROM (SELECT id,
               row_number() OVER (
                   PARTITION BY workspace_id, purlay_channel_name_key(name) ORDER BY created_at, id
               ) AS place
          FROM channels
         WHERE type <> 'direct_message' AND deleted_at IS NULL) AS sharing
 WHERE channels.id = sharing.id AND sharing.place > 1;

DROP INDEX idx_channels_unique_name;
CREATE UNIQUE INDEX idx_channels_unique_name
    ON channels (workspace_id, purlay_channel_name_key(name), (CASE WHEN kept_name = name THEN id END))
    NULLS NOT DISTINCT
    WHERE type <> 'direct_message' AND deleted_at IS NULL;
