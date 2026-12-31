/** What each offered description shows of its text (#2590): its beginning, or from where those that begin alike part. */
import { describe, expect, test } from 'bun:test';
import type { DescriptionText } from './description-editor';
import { offerWordsOf } from './description-offer-words';

const plain = (text: string): DescriptionText => ({ text, format: 'plain' });
const markdown = (text: string): DescriptionText => ({ text, format: 'markdown' });

/** 80 signs that two texts share, more than an offer shows. */
const SHARED = 'Kemeraltı şubesinin açılışından önce tedarikçilerle yapılan görüşmelerin özeti';

describe('the words an offer shows', () => {
  test('a text alone, or beside one that begins otherwise, shows its beginning', () => {
    const first = plain(`${SHARED} dosyalandı`);
    const other = plain('Raflar salı günü geliyor');
    expect(offerWordsOf(first, [first, other])).toBe(
      'Kemeraltı şubesinin açılışından önce tedarikçilerle yapılan…',
    );
    expect(offerWordsOf(other, [first, other])).toBe('Raflar salı günü geliyor');
  });

  test('two that begin alike show their words from the word where they differ, marked as cut', () => {
    const filed = plain(`${SHARED} dosyalandı ve arşive kaldırıldı`);
    const signed = plain(`${SHARED} imzalandı`);
    expect(offerWordsOf(filed, [filed, signed])).toBe('…dosyalandı ve arşive kaldırıldı');
    expect(offerWordsOf(signed, [filed, signed])).toBe('…imzalandı');
  });

  test('a difference inside a long Turkish word shows that whole word', () => {
    const one = plain(`${SHARED} Çekoslovakyalılaştıramadıklarımızdan`);
    const two = plain(`${SHARED} Çekoslovakyalılaştırabildiklerimizden`);
    expect(offerWordsOf(one, [one, two])).toBe('…Çekoslovakyalılaştıramadıklarımızdan');
  });

  test('a text and the same written further: the shorter shows its last word', () => {
    const short = plain(SHARED);
    const further = plain(`${SHARED} ve ekleri`);
    expect(offerWordsOf(short, [short, further])).toBe('…özeti');
    expect(offerWordsOf(further, [short, further])).toBe('…ve ekleri');
  });

  test('of three, one that parts later counts its own nearest neighbour', () => {
    const first = plain(`${SHARED} ocak ayında bitti`);
    const second = plain(`${SHARED} ocak ayında başladı`);
    const third = plain(`${SHARED} dosyada`);
    const all = [first, second, third];
    expect(offerWordsOf(first, all)).toBe('…bitti');
    expect(offerWordsOf(second, all)).toBe('…başladı');
    expect(offerWordsOf(third, all)).toBe('…dosyada');
  });

  test('what follows the difference is cut at the end as a beginning is', () => {
    const one = plain(`${SHARED} bir ${'uzun '.repeat(30)}`);
    const two = plain(`${SHARED} iki`);
    const words = offerWordsOf(one, [one, two]);
    expect(words.startsWith('…bir uzun')).toBe(true);
    expect(words.endsWith('uzun…')).toBe(true);
    expect(Array.from(words).length).toBeLessThanOrEqual(62);
  });

  test('the same words marked otherwise are told apart by what is written', () => {
    const bold = markdown(`${SHARED} **kesin**`);
    const slanted = markdown(`${SHARED} _kesin_`);
    expect(offerWordsOf(bold, [bold, slanted])).toBe('…**kesin**');
    expect(offerWordsOf(slanted, [bold, slanted])).toBe('…_kesin_');
  });

  test('two that are the same words throughout show their beginning, and an empty one nothing', () => {
    const one = plain('Aynı');
    expect(offerWordsOf(one, [one, markdown('Aynı')])).toBe('Aynı');
    expect(offerWordsOf(plain('  '), [plain('  '), one])).toBe('');
  });
});
