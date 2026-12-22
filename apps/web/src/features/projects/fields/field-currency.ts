/**
 * The currencies a number field is offered (D-457): the four a team most often counts in first, then every ISO 4217 code the
 * browser knows by a search ("Other…"). The words and the sample are the browser's own, in the language the person reads Purlay
 * in, so no table of currencies is kept here.
 */
import { savedViewNameKey, type FieldNumberFormat } from '@purlay/types';

export const SHORT_CURRENCIES: readonly string[] = ['TRY', 'EUR', 'USD', 'GBP'];

/** The most a search lists at once: every code is a keystroke or two away, and a long list is a scroll. */
const SEARCH_RESULTS_MAX = 8;

/** Every currency the browser can name, by its ISO 4217 code. */
export const allCurrencies = (): readonly string[] => Intl.supportedValuesOf('currency');

export const currencyName = (code: string, locale: string): string =>
  new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code;

/**
 * The currencies a search finds, the codes that start with it first: matched by code or by name under the one folding of names,
 * so "lira" finds the Turkish lira whatever the letter case, and "I" and "İ" are one letter.
 */
export const currenciesFound = (
  query: string,
  codes: readonly string[],
  locale: string,
): readonly string[] => {
  const asked = savedViewNameKey(query);
  if (asked === '') return codes.slice(0, SEARCH_RESULTS_MAX);
  const byCode = codes.filter((code) => savedViewNameKey(code).startsWith(asked));
  const byName = codes.filter(
    (code) =>
      !byCode.includes(code) && savedViewNameKey(currencyName(code, locale)).includes(asked),
  );
  return [...byCode, ...byName].slice(0, SEARCH_RESULTS_MAX);
};

/** A number as its field shows it: "₺412.500", "%45", "1.250,5", in the person's language. */
export const numberAsShown = (value: number, format: FieldNumberFormat, locale: string): string => {
  const digits = { minimumFractionDigits: format.decimals, maximumFractionDigits: format.decimals };
  if (format.style === 'percent')
    return new Intl.NumberFormat(locale, { style: 'percent', ...digits }).format(value / 100);
  if (format.style === 'currency')
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: format.currency,
      ...digits,
    }).format(value);
  return new Intl.NumberFormat(locale, digits).format(value);
};
