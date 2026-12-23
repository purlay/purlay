-- purlay: large-table-ok: workspaces holds one row a workspace, and a constant default rewrites nothing
-- 0140_workspace_forbidden_words
--
-- The words a workspace's owners and admins do not allow in what its people write for each other (D-480), as they spelled
-- them. Empty in every workspace until somebody adds one. How many and how long is the service's to hold, with a word that is
-- none; the CHECK is only the last wall in front of a list that would slow every message.
--
-- Undone by a later migration, never by editing this one: `ALTER TABLE workspaces DROP COLUMN IF EXISTS forbidden_words`.
-- The list is then gone, and every word is allowed as before this file.

ALTER TABLE workspaces
    ADD COLUMN forbidden_words TEXT[] NOT NULL DEFAULT '{}'
        CONSTRAINT workspaces_forbidden_words_bounded CHECK (cardinality(forbidden_words) <= 500);
