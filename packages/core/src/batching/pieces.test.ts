import { describe, expect, it } from 'bun:test';
import { EngineError, type TranslateEvent } from '../types/engine.ts';
import { PieceAssembler, splitLongText } from './pieces.ts';

describe('splitLongText', () => {
  it('keeps short text whole', () => {
    expect(splitLongText('Short.', 10)).toEqual(['Short.']);
    expect(splitLongText('', 10)).toEqual(['']);
  });

  it('cuts after sentences and loses nothing', () => {
    const text = 'One two three. Four five six. Seven eight nine.';
    expect(splitLongText(text, 32)).toEqual([
      'One two three. Four five six. ',
      'Seven eight nine.',
    ]);
    expect(splitLongText('第一句话。第二句话。第三句话。', 11)).toEqual([
      '第一句话。第二句话。',
      '第三句话。',
    ]);
  });

  it('prefers a sentence end outside placeholders', () => {
    const text = 'Intro is here now. <a1>Linked one. Linked two.</a1> The end.';
    expect(splitLongText(text, 34)[0]).toBe('Intro is here now. ');
  });

  it('never cuts inside a tag, an entity or a surrogate pair', () => {
    const text = 'abcdefg<a1>hij</a1>&amp;klm😀nop&lt;qrs<b2/>tuv'.repeat(3);
    for (let max = 8; max < 24; max++) {
      const pieces = splitLongText(text, max);
      expect(pieces.join('')).toBe(text);
      for (const p of pieces) {
        expect(p.length).toBeLessThanOrEqual(max);
        expect(p.replace(/<\/?[a-z]\d\/?>|&(?:amp|lt);/g, '')).not.toMatch(/[<>&;]/);
        expect(p).not.toMatch(/\p{Surrogate}/u);
      }
    }
  });
});

const done = (id: string, text: string): TranslateEvent => ({ type: 'done', id, text });
const delta = (id: string, text: string): TranslateEvent => ({ type: 'delta', id, text });

describe('PieceAssembler', () => {
  const long = { id: 'x', text: 'One two three. Four five six.' };

  it('passes unsplit items through', () => {
    const a = new PieceAssembler([{ id: 'a', text: 'Hi' }], 20);
    expect(a.units).toEqual([{ id: 'a', text: 'Hi' }]);
    expect(a.accept(done('a', '嗨'))).toEqual([done('a', '嗨')]);
  });

  it('joins pieces in order whatever order they finish in', () => {
    const zh = new PieceAssembler([long], 20);
    expect(zh.units.map((u) => u.id)).toEqual(['x#0', 'x#1']);
    expect(zh.accept(done('x#1', '四五六。'))).toEqual([]);
    expect(zh.accept(done('x#0', '一二三。'))).toEqual([done('x', '一二三。四五六。')]);
    const fr = new PieceAssembler([long], 20);
    fr.accept(done('x#0', 'Un deux.'));
    expect(fr.accept(done('x#1', 'Quatre.'))).toEqual([done('x', 'Un deux. Quatre.')]);
  });

  it('streams pieces in reading order', () => {
    const a = new PieceAssembler([long], 20);
    expect(a.accept(delta('x#1', '四'))).toEqual([]);
    expect(a.accept(delta('x#0', '一'))).toEqual([delta('x', '一')]);
    expect(a.accept(done('x#0', '一'))).toEqual([delta('x', ' 四')]);
    expect(a.accept(delta('x#1', '五'))).toEqual([delta('x', '五')]);
  });

  it('reports one error per item', () => {
    const a = new PieceAssembler([long], 20);
    const error = new EngineError('network', 'down');
    expect(a.accept({ type: 'error', id: 'x#0', error })).toEqual([
      { type: 'error', id: 'x', error },
    ]);
    expect(a.accept({ type: 'error', id: 'x#1', error })).toEqual([]);
    expect(a.accept(done('x#1', '四五六。'))).toEqual([]);
  });
});
