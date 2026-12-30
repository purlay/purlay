/**
 * What a live frame's delivery has to know of those it is for, asked of the database for everyone waiting at once (D-266,
 * D-514): as the delivery's own, whoever published the frame, so it takes neither their share of the pool nor their time.
 */
import { asFrameDelivery, FRAME_DELIVERY_MS } from './module-budget';

export interface DeliveryLimits {
  /** How long one read may take. */
  readonly readMs: number;
  /**
   * The longest anybody waits, counted from when they asked: enough over one read's time that a read which runs out of its
   * own has ended, and settled who was behind it, before those it was asked for give up.
   */
  readonly waitMs: number;
}

const DELIVERY_LIMITS: DeliveryLimits = {
  readMs: FRAME_DELIVERY_MS,
  waitMs: FRAME_DELIVERY_MS + 100,
};

interface Waiting<Question, Answer> {
  readonly question: Question;
  /** Answered, refused or given up: whoever comes first. */
  settled: boolean;
  readonly answer: (answer: Answer) => void;
  readonly refuse: (error: Error) => void;
}

/** Who asked since the last read began. */
interface Line<Question, Answer> {
  waiting: Waiting<Question, Answer>[];
}

const timedOut = (): DOMException =>
  new DOMException('A live frame waited too long for its audience.', 'TimeoutError');

/** Runs one read as the delivery's own, and ends it when its time is up. */
const withinReadTime = async <Result>(ms: number, read: () => Promise<Result>): Promise<Result> => {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(timedOut());
  }, ms);
  try {
    return await asFrameDelivery(read, controller.signal);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * One read at a time for each key: who waits while one runs is answered by the next, however many they are, so nobody takes an
 * answer read before they asked, a burst of frames holds no more connections than one, and nothing is kept once told. A read
 * that fails refuses those behind it too: asked again, a database that did not answer would hold each group in turn.
 *
 * `read` answers in the order of the questions.
 */
export const askedTogether = <Question, Answer>(
  read: (key: string, questions: readonly Question[]) => Promise<readonly Answer[]>,
  limits: DeliveryLimits = DELIVERY_LIMITS,
): ((key: string, question: Question, signal: AbortSignal) => Promise<Answer>) => {
  type Asker = Waiting<Question, Answer>;
  /** One that is here is being asked. */
  const lines = new Map<string, Line<Question, Answer>>();
  /** The next read's askers; who has given up is not asked. */
  const take = (line: Line<Question, Answer>): readonly Asker[] => {
    const asking = line.waiting.filter((one) => !one.settled);
    line.waiting = [];
    return asking;
  };
  const drain = async (key: string, line: Line<Question, Answer>): Promise<void> => {
    for (let asking = take(line); asking.length > 0; asking = take(line)) {
      try {
        const answers = await withinReadTime(
          limits.readMs,
          async () =>
            await read(
              key,
              asking.map((one) => one.question),
            ),
        );
        if (answers.length !== asking.length)
          throw new Error('A live frame’s audience was not answered in full');
        answers.forEach((answer, at) => asking[at]?.answer(answer));
      } catch (error) {
        for (const one of [...asking, ...take(line)]) one.refuse(error as Error);
      }
    }
    lines.delete(key);
  };
  return (key, question, signal): Promise<Answer> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason as Error);
        return;
      }
      const settle = (finish: () => void): void => {
        if (asker.settled) return;
        asker.settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', giveUp);
        finish();
      };
      const asker: Asker = {
        question,
        settled: false,
        answer: (answer) => {
          settle(() => {
            resolve(answer);
          });
        },
        refuse: (error) => {
          settle(() => {
            reject(error);
          });
        },
      };
      const giveUp = (): void => {
        asker.refuse(signal.reason as Error);
      };
      const timer = setTimeout(() => {
        asker.refuse(timedOut());
      }, limits.waitMs);
      signal.addEventListener('abort', giveUp, { once: true });
      const asked = lines.get(key);
      if (asked !== undefined) {
        asked.waiting.push(asker);
        return;
      }
      const line: Line<Question, Answer> = { waiting: [asker] };
      lines.set(key, line);
      // After the others of this turn have joined.
      queueMicrotask(() => {
        void drain(key, line);
      });
    });
};
