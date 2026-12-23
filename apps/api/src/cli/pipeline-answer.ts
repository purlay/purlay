/** What a budget's command answers the pipeline that ran it, beside its exit code. */
import { appendFileSync } from 'node:fs';

/**
 * Writes what the command answers the pipeline (`GITHUB_OUTPUT`) and says the exit code. An answer with nowhere to go is a
 * failure: a run that passed only because main is measured next would never have main measured, and its regression would
 * pass unjudged; a promotion would not say whether the numbers were kept.
 */
export const handOver = (
  outputs: Readonly<Record<string, string>> | undefined,
  code: number,
  file: string | undefined,
  write: (file: string, text: string) => void = appendFileSync,
): { readonly code: number; readonly lines: readonly string[] } => {
  if (outputs === undefined) return { code, lines: [] };
  if (file === undefined || file === '')
    return {
      code: 1,
      lines: [
        `GITHUB_OUTPUT is unset: nowhere to say ${Object.keys(outputs).join(', ')}, so this fails here`,
      ],
    };
  for (const [key, value] of Object.entries(outputs)) write(file, `${key}=${value}\n`);
  return { code, lines: [] };
};
