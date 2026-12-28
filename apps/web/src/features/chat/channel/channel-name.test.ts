import { describe, expect, test } from 'bun:test';
import { CHANNEL_NAME_MAX } from '@purlay/types';
import {
  CHANNEL_NAME,
  draftOf,
  editDraft,
  finishedChannelName,
  toChannelName,
  type NameDraft,
} from './channel-name';

/** The text typed key by key into the draft, from a place in it on. */
const typedInto = (before: NameDraft, text: string, at = before.name.length): NameDraft => {
  let draft = before;
  let caret = at;
  for (const key of text) {
    const value = draft.name.slice(0, caret) + key + draft.name.slice(caret);
    ({ draft, caret } = editDraft(draft, {
      value,
      caret: caret + key.length,
      inserted: key.length,
    }));
  }
  return draft;
};
const typed = (text: string): NameDraft => typedInto(draftOf(''), text);
/** The letters from one place to another taken out, or `put` in their place at once. */
const replaced = (draft: NameDraft, from: number, to: number, put = ''): NameDraft =>
  editDraft(draft, {
    value: draft.name.slice(0, from) + put + draft.name.slice(to),
    caret: from + put.length,
    inserted: put.length,
  }).draft;

/** D-123's table: what a capital I is, by the word it stands in. */
const CAPITAL_I: [string, string][] = [
  ['ÇALIŞMA İZLERİ', 'çalışma-izleri'],
  ['IŞIK', 'ışık'],
  ['Işık', 'ışık'],
  ['DIŞ', 'dış'],
  ['API ÇALIŞMASI', 'api-çalışması'],
  ['CI/ÇIKTI', 'ci-çıktı'],
  ['API', 'api'],
  ['CI', 'ci'],
  ['INFO', 'info'],
  ['ISPARTA', 'isparta'],
  ['ISPARTA İLİ', 'isparta-ili'],
  ['İSTANBUL IRMAĞI', 'istanbul-ırmağı'],
  ['İLK ALANI', 'ilk-alani'],
  ['ALANı', 'alanı'],
  ['BIN2ÇAY', 'bin2çay'],
];

describe('a channel name, as it is typed', () => {
  test.each([
    ['Genel Sohbet', 'genel-sohbet'],
    ['Çalışma İzleri', 'çalışma-izleri'],
    ['çğıöşü ÇĞÖŞÜ', 'çğıöşü-çğöşü'],
    ['İstanbul Ekibi', 'istanbul-ekibi'],
    ['ırmak', 'ırmak'],
    ['kritik iş', 'kritik-iş'],
    // Another language's marks still come off, and what only looks like a Latin letter is no letter here.
    ['Café Crème', 'cafe-creme'],
    ['Āda ṡu', 'ada-su'],
    ['аpi', 'pi'],
    ['ekip 🚀 plan', 'ekip-plan'],
    ['  front--end  ', 'front-end-'],
    ['#api / web', 'api-web'],
    ['deploys_2026', 'deploys-2026'],
    ['already-fine', 'already-fine'],
  ])('%p becomes %p', (typed, wanted) => {
    expect(toChannelName(typed)).toBe(wanted);
  });

  test.each(CAPITAL_I)('%p is %p, at once, key by key and with its marks apart', (text, wanted) => {
    expect(toChannelName(text)).toBe(wanted);
    expect(typed(text).name).toBe(wanted);
    expect(typed(text.normalize('NFD')).name).toBe(wanted);
  });

  test('an I waits for its word: taking the Turkish letter out, and putting one in, changes it', () => {
    const dış = typed('DIŞ');
    const di = replaced(dış, 2, 3);
    expect(di.name).toBe('di');
    expect(typedInto(di, 'ş').name).toBe('dış');
    expect(replaced(typed('ALANI'), 0, 0, 'ş').name).toBe('şalanı');
    // A hyphen put in the middle makes two words of it, and taking it out makes one again.
    const two = replaced(typed('KISAŞ'), 3, 3, ' ');
    expect(two.name).toBe('kis-aş');
    expect(replaced(two, 3, 4).name).toBe('kısaş');
  });

  test('a letter typed or put right by hand is never changed again', () => {
    expect(typedInto(typed('di'), 'Ş').name).toBe('diş');
    const dış = typed('DIŞ');
    const byHand = replaced(dış, 1, 2, 'i');
    expect(byHand.name).toBe('diş');
    expect(typedInto(byHand, 'ÇI').name).toBe('dişçı');
    // The same letter over itself: nothing to see, and it is the person's now.
    expect(typedInto(replaced(typed('DI'), 1, 2, 'i'), 'Ş').name).toBe('diş');
    expect(replaced(replaced(dış, 1, 2, 'ı'), 2, 3).name).toBe('dı');
  });

  test('a paste in the middle leaves the letters around it what they were typed as', () => {
    const draft = replaced(typed('KI-SI'), 2, 2, 'LIŞ');
    expect(draft.name).toBe('kılış-si');
    expect(typedInto(draft, 'ç').name).toBe('kılış-sıç');
  });

  test('a name that was there before is kept as it is until it is typed into', () => {
    expect(draftOf('Ürün Işık').name).toBe('Ürün Işık');
    expect(typedInto(draftOf('Ürün Işık'), '2').name).toBe('ürün-ışık2');
  });

  test('without the browser’s word for what is new, it is found by comparing', () => {
    const { draft, caret } = editDraft(typed('DI'), { value: 'diŞ', caret: 3 });
    expect([draft.name, caret]).toEqual(['dış', 3]);
    // A caret that says nothing, as undo may leave it.
    expect(editDraft(typed('DIŞK'), { value: 'dşk', caret: 0 }).draft.name).toBe('dşk');
  });

  test('what does not fit is left out of what was put in, not off the end', () => {
    const full = draftOf(`${'a'.repeat(CHANNEL_NAME_MAX - 1)}z`);
    expect(replaced(full, 1, 1, 'ççç').name).toBe(full.name);
    const { draft, caret } = editDraft(draftOf(`${'a'.repeat(60)}z`), {
      value: `b${'ş'.repeat(10).normalize('NFD')}${'a'.repeat(60)}z`,
      caret: 21,
    });
    expect(draft.name).toBe(`bşş${'a'.repeat(60)}z`);
    expect(caret).toBe(3);
  });

  test('a letter and its mark typed apart are the one letter, a Mac file’s name among them', () => {
    for (const typed of ['Çalışma İzleri', 'ğüşöç', 'Café'])
      expect(toChannelName(typed.normalize('NFD'))).toBe(toChannelName(typed));
    expect(toChannelName('Çalışma İzleri'.normalize('NFD'))).toBe('çalışma-izleri');
  });

  test('the limit counts letters as the server does: a Turkish letter is one', () => {
    expect(toChannelName('ş'.repeat(100))).toBe('ş'.repeat(CHANNEL_NAME_MAX));
    expect(toChannelName('ş'.repeat(CHANNEL_NAME_MAX).normalize('NFD'))).toBe(
      'ş'.repeat(CHANNEL_NAME_MAX),
    );
  });

  test('a separator just typed stays, so the next word has somewhere to go', () => {
    expect(toChannelName('genel ')).toBe('genel-');
    expect(toChannelName('genel-s')).toBe('genel-s');
  });

  test('nothing is left of what has no letter or number, and nothing is longer than the contract allows', () => {
    expect(toChannelName('!!!')).toBe('');
    expect(toChannelName('a'.repeat(100))).toHaveLength(CHANNEL_NAME_MAX);
  });

  test('what is sent has no hyphen at its end, and satisfies the rule', () => {
    for (const typed of ['Genel Sohbet ', 'İstanbul—', 'Ölçüm Şeması', 'x']) {
      const name = finishedChannelName(typed);
      expect(name.endsWith('-')).toBe(false);
      expect(CHANNEL_NAME.test(name)).toBe(true);
    }
  });
});
