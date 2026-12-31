### Fixed

- **A message two tabs hold is sent once after a long outage** — each tab took a new id for it, so it could be in the channel twice; the tabs of a browser now agree on one, and a tab that is closed meanwhile leaves nothing unsent, #2660 (D-82)
