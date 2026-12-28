### Fixed

- **Chat** — a message that got no answer in three seconds is sent once more behind its row: it still says *Failed to send* at that moment, and turns to sent by itself when the server has it, where a silent connection left it until Retry was pressed. It is never in the channel twice, #2628 (D-82)
