import { describe, expect, it } from 'vitest';

import { isQualified, searchKeyOf, searchTermOf, termsOf, typedTermAt, typedTermsOf } from '../utils/shared/search-terms';

describe('the key of a search', () => {
  it('is the same however the words are typed, and none when there are none', () => {
    expect(searchKeyOf('  Наруто   УЗУМАКИ ')).toBe('наруто узумаки');
    expect(searchKeyOf('Ёлка,  Луффи ,')).toBe('елка,луффи');
    expect(['', ' , ', ' + ', ' - ', '+ -'].map(searchKeyOf)).toEqual([null, null, null, null, null]);
  });

  it('is the same for a plus and a comma, and marks what is left out', () => {
    expect(searchKeyOf('Мэттью + Кагуя')).toBe(searchKeyOf('Мэттью, Кагуя'));
    expect(searchKeyOf('Мэттью + Кагуя - Акаги')).toBe('мэттью,кагуя,-акаги');
    expect(searchKeyOf('Мэттью -Акаги -Мусаши')).toBe('мэттью,-акаги,-мусаши');
    expect(searchKeyOf('-Акаги')).toBe('-акаги');
  });

  it.each(['-', '–', '—', '−'])('takes %s for a minus, since a phone puts its own dash', (dash) => {
    expect(searchKeyOf(`Мэттью ${dash} Акаги`)).toBe('мэттью,-акаги');
  });

  it('reads signs before every name, with commas between them', () => {
    expect(searchKeyOf('+ Мэттью, + Кагуя, - Акаги')).toBe('мэттью,кагуя,-акаги');
    expect(searchKeyOf('+ пак: Сладость или гадость, - Флинс (Genshin Impact)')).toBe('пак:сладость или гадость,-флинс genshin impact');
  });

  it('goes on in the same way after a comma: the same sign and the same kind', () => {
    expect(searchKeyOf('Мэттью - Акаги, Мусаши')).toBe('мэттью,-акаги,-мусаши');
    expect(searchKeyOf('+ пак: Сладость, Магические земли')).toBe('пак:сладость,пак:магические земли');
    expect(searchKeyOf('- персонаж: Флинс, Кагуя, карта: Мэттью S, Акаги F')).toBe('-персонаж:флинс,-персонаж:кагуя,-карта:мэттью s,-карта:акаги f');
  });

  it('starts anew after a semicolon and after a sign', () => {
    expect(searchKeyOf('- персонаж: Флинс, Кагуя; Акаги')).toBe('-персонаж:флинс,-персонаж:кагуя,акаги');
    expect(searchKeyOf('пак: Сладость; Мэттью, Кагуя')).toBe('пак:сладость,мэттью,кагуя');
    expect(searchKeyOf('пак: Сладость, + Мэттью')).toBe('пак:сладость,мэттью');
    expect(searchKeyOf('пак: Сладость, - Мэттью, Кагуя')).toBe('пак:сладость,-мэттью,-кагуя');
    expect([' ; ', 'Мэттью ;', '; Мэттью'].map(searchKeyOf)).toEqual([null, 'мэттью', 'мэттью']);
  });

  it('leaves the signs inside brackets to the title', () => {
    expect(searchKeyOf('Сиан Берт (Регрессировавший сын герцога - убийца) + Кагуя')).toBe('сиан берт регрессировавший сын герцога - убийца,кагуя');
    expect(searchKeyOf('Лео (Рыцарь, живущий одним днём)')).toBe('лео рыцарь живущий одним днем');
    expect(searchKeyOf('Лео (Рыцарь + Кагуя')).toBe('лео рыцарь,кагуя');
  });

  it('leaves a hyphen inside a word alone', () => {
    expect(searchKeyOf('Сэ-ра')).toBe('сэ-ра');
    expect(searchKeyOf('Ван-Пис - Луффи')).toBe('ван-пис,-луффи');
  });

  it('does not change while the sign is typed and no name follows it yet', () => {
    expect(['Мэттью', 'Мэттью ', 'Мэттью +', 'Мэттью + ', 'Мэттью -', 'Мэттью - '].map(searchKeyOf)).toEqual(Array.from({ length: 6 }, () => 'мэттью'));
  });
});

const plain = (...words: string[]) => ({ kind: 'any', words, titleWords: [], rank: null });

describe('the terms of a search', () => {
  it('are the added and the left out ones, each with what it is asked for', () => {
    expect(termsOf('пак:сладость или гадость,кагуя,-флинс')).toEqual({
      added: [{ ...plain('сладость', 'или', 'гадость'), kind: 'pack' }, plain('кагуя')],
      leftOut: [plain('флинс')],
    });
  });

  it.each([
    ['Персонаж: Флинс (Genshin Impact)', { kind: 'character', words: ['флинс'], titleWords: ['genshin', 'impact'], rank: null }],
    ['карта: Флинс B (Genshin Impact)', { kind: 'card', words: ['флинс'], titleWords: ['genshin', 'impact'], rank: 'B' }],
    ['карта: Флинс в', { kind: 'card', words: ['флинс'], titleWords: [], rank: 'B' }],
    ['карта: L', { kind: 'card', words: ['l'], titleWords: [], rank: null }],
    [' ПАК :  Сладость', { kind: 'pack', words: ['сладость'], titleWords: [], rank: null }],
    ['тайтл: (Рыцарь, живущий)', { kind: 'title', words: ['рыцарь', 'живущий'], titleWords: [], rank: null }],
    ['персонаж:', { kind: 'character', words: [], titleWords: [], rank: null }],
  ])('reads %s, and reads the same out of its key', (text, term) => {
    expect(searchTermOf(text)).toEqual(term);
    const key = searchKeyOf(text);
    expect(key === null ? term : termsOf(key).added[0]).toEqual(term);
  });

  it('takes the word without a colon for a name, and another word with a colon for a part of the title', () => {
    expect(searchTermOf('Пак Сиху')).toEqual(plain('пак', 'сиху'));
    expect(searchTermOf('Re:Zero')).toEqual(plain('re:zero'));
  });

  it('say whether one of them is asked for by its kind', () => {
    expect([isQualified('кагуя'), isQualified('кагуя,-пак:сладость'), isQualified('тайтл:x', 'pack'), isQualified('-пак:x', 'pack')]).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });
});

describe('the term under the caret', () => {
  const query = '+ пак: Сладость, - Флинс (Genshin Impact)';
  const textAt = (caret: number) => {
    const term = typedTermAt(query, caret);
    return term && [term.isLeftOut, query.slice(term.start, term.end)];
  };

  it('is the text between the signs around it', () => {
    expect(textAt(query.length)).toEqual([true, ' Флинс (Genshin Impact)']);
    expect(textAt(6)).toEqual([false, ' пак: Сладость']);
  });

  it('is empty right after a sign', () => {
    const typed = 'Мэттью - ';
    const term = typedTermAt(typed, typed.length);
    expect([term?.isLeftOut, term && typed.slice(term.start, term.end)]).toEqual([true, ' ']);
    expect(typedTermsOf('')).toEqual([{ isLeftOut: false, contextKind: 'any', start: 0, end: 0 }]);
  });
});
