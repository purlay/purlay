/**
 * What the demo server started, held so that it takes it along when it is told to stop, at any point of its start: a child left
 * running keeps its port and its database, and the next start finds them taken.
 */
export interface Held {
  /** Keeps a process it started, to be ended with it. */
  readonly hold: <Child extends { kill: () => void }>(child: Child) => Child;
  /** What is closed besides the processes, once there is something of it to close. */
  readonly closingWith: (close: () => Promise<void>) => void;
  /** Ends what is held, closes the rest and ends the process. */
  readonly end: () => Promise<void>;
}

export const endingItsChildren = (
  exit: (code: number) => void = (code) => process.exit(code),
): Held => {
  const children: { kill: () => void }[] = [];
  let close = (): Promise<void> => Promise.resolve();
  const end = async (): Promise<void> => {
    for (const child of children) child.kill();
    await close();
    exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void end());
  const held: Held = {
    hold: (child) => {
      children.push(child);
      return child;
    },
    closingWith: (next) => {
      close = next;
    },
    end,
  };
  return held;
};
