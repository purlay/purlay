/**
 * Both ends of one loopback connection as the kernel counts them, for the front's navigation log (#1368): how much each end
 * has sent, had acknowledged and not yet read. Numbers and the state alone, never an address or a byte of what was said.
 */

interface ConnectionEnd {
  readonly state: string;
  /** Arrived here and not read by the program that holds this end. */
  readonly unread: number;
  /** Written here and not acknowledged by the other end. */
  readonly unacknowledged: number;
  readonly counters: Readonly<Record<string, number>>;
}

export interface ConnectionEnds {
  readonly browser: ConnectionEnd | null;
  readonly front: ConnectionEnd | null;
}

const COUNTERS = [
  'bytes_sent',
  'bytes_retrans',
  'bytes_acked',
  'bytes_received',
  // Milliseconds since the last of each.
  'lastsnd',
  'lastrcv',
  'lastack',
];

const portOf = (address: string): number => Number(address.slice(address.lastIndexOf(':') + 1));

/** What `ss --oneline` says of the connection the browser holds at `browserPort`; `null` where it lists neither end. */
export const endsIn = (listing: string, browserPort: number): ConnectionEnds | null => {
  let browser: ConnectionEnd | null = null;
  let front: ConnectionEnd | null = null;
  for (const line of listing.split('\n')) {
    const [state, unread, unacknowledged, local, peer, ...details] = line.trim().split(/\s+/);
    if (state === undefined || local === undefined || peer === undefined) continue;
    const counters: Record<string, number> = {};
    for (const detail of details) {
      const [name, value] = detail.split(':');
      if (name !== undefined && COUNTERS.includes(name)) counters[name] = Number(value);
    }
    const end = {
      state,
      unread: Number(unread),
      unacknowledged: Number(unacknowledged),
      counters,
    };
    if (portOf(local) === browserPort) browser = end;
    else if (portOf(peer) === browserPort) front = end;
  }
  return browser === null && front === null ? null : { browser, front };
};

/** Asks the kernel through `ss`, which only Linux has: elsewhere, or when it does not answer, there is nothing to say. */
export const connectionEnds = async (
  browserPort: number,
  program = 'ss',
): Promise<ConnectionEnds | null> => {
  const port = `:${String(browserPort)}`;
  try {
    const asked = Bun.spawn(
      [program, '--tcp', '--info', '--numeric', '--no-header', '--oneline'].concat(
        ['sport', '=', port],
        ['or', 'dport', '=', port],
      ),
      { stdout: 'pipe', stderr: 'ignore', timeout: 5000 },
    );
    return endsIn(await new Response(asked.stdout).text(), browserPort);
  } catch {
    return null;
  }
};
