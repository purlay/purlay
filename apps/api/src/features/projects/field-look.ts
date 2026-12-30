/**
 * A number field's look (D-457): between the contract's shape and the three columns that hold it, and which currency may be
 * written.
 */
import type { FieldNumberFormat } from '@purlay/types';
import { invalid } from './item-row';

interface LookColumns {
  readonly number_format: string | null;
  readonly currency: string | null;
  readonly decimals: number | null;
}

/** A number field's look as its three columns hold it; a currency only with its code (`project_fields_currency`). */
export const numberFormatOf = (row: LookColumns): FieldNumberFormat => {
  const decimals = row.decimals ?? 0;
  if (row.number_format === 'currency')
    return { style: 'currency', currency: row.currency ?? '', decimals };
  return { style: row.number_format === 'percent' ? 'percent' : 'plain', decimals };
};

/** The three columns a number's look is kept in; none for any other kind. A project made from a template writes them too. */
export const numberColumns = (format: FieldNumberFormat | undefined): LookColumns =>
  format === undefined
    ? { number_format: null, currency: null, decimals: null }
    : {
        number_format: format.style,
        currency: format.style === 'currency' ? format.currency : null,
        decimals: format.decimals,
      };

/**
 * A currency is one the server's runtime names, asked where one is written. A browser offers no code outside this list, and
 * may offer fewer. A code stored before is read as it is, and kept by a change that does not name another.
 */
export const requireCurrency = (look: FieldNumberFormat | undefined, held: string | null): void => {
  if (look?.style !== 'currency' || look.currency === held) return;
  if (!Intl.supportedValuesOf('currency').includes(look.currency))
    throw invalid('number', 'No currency has this ISO 4217 code.');
};
