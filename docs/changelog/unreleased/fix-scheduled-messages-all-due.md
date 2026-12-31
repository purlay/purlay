### Fixed

- **Scheduled messages go out on time however many are due at once** — a server sent a hundred every fifteen seconds, so of five thousand set for nine in the morning the last went out thirteen minutes late; it now sends all that are due in one go, and workspaces take turns, so that one with thousands keeps no other waiting, and a message that fails unexpectedly holds up none behind it, #2905 (D-316)
