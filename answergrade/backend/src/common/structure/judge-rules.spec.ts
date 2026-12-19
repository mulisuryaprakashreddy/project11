import { describe, expect, it } from 'vitest';
import { ideasOf, pointMarks, quoted } from './judge-rules.js';

describe('the ideas of a value point', () => {
  it('splits "any N" lists, with ";" or with ","', () => {
    expect(ideasOf('Any three: technology; education; urbanisation and migration; new laws')).toEqual({
      items: ['technology', 'education', 'urbanisation and migration', 'new laws'], need: 3,
    });
    expect(ideasOf('Any two: family, school, peer group, mass media, religion')).toEqual({
      items: ['family', 'school', 'peer group', 'mass media', 'religion'], need: 2,
    });
  });

  it('keeps an ordinary point whole, also one with commas', () => {
    expect(ideasOf('Ascribed status is given by birth, e.g. caste, sex')).toEqual({ items: ['Ascribed status is given by birth, e.g. caste, sex'], need: 1 });
    // a list no longer than what is asked for is one idea
    expect(ideasOf('Any two: learned; shared').need).toBe(1);
  });
});

describe('quotes the judge gives as evidence', () => {
  it('must be in the answer, allowing for a word the model tidied', () => {
    const answer = 'The family teaches children Valuer\n£ manners';
    expect(quoted('The family teaches children Valuer', answer)).toBe(true);
    expect(quoted('the family teaches children values and manners', answer)).toBe(true);
    expect(quoted('The family looks after the old', answer)).toBe(false);
    expect(quoted('', answer)).toBe(false);
  });

  it('works in Indian scripts, vowel signs included', () => {
    expect(quoted('परिवार बच्चों को संस्कार देता है', 'परिवार बच्चों को संस्कार देता है।')).toBe(true);
    expect(quoted('కుటుంబం పిల్లలకు విలువలు', 'కుటుంబం పిల్లలకు విలువలు నేర్పుతుంది')).toBe(true);
  });
});

describe('marks of a value point from the verdicts', () => {
  const answer = 'Technology changes work. Education changes ideas.';
  it('gives the share of an "any three" point that was written', () => {
    const ideas = ideasOf('Any three: technology; education; urbanisation; new laws');
    const r = pointMarks(ideas, [
      { verdict: 'given', quote: 'Technology changes work' },
      { verdict: 'given', quote: 'Education changes ideas' },
      { verdict: 'missing', quote: '' },
      { verdict: 'missing', quote: '' },
    ], 3, answer);
    expect(r).toEqual({ marks: 2, evidence: 'Technology changes work · Education changes ideas' });
  });

  it('never gives more than the point, and half for a point partly given', () => {
    const ideas = ideasOf('Any two: technology; education; laws');
    const all = [{ verdict: 'given' as const, quote: 'Technology' }, { verdict: 'given' as const, quote: 'Education' }, { verdict: 'given' as const, quote: 'Education' }];
    expect(pointMarks(ideas, all, 2, answer).marks).toBe(2);
    expect(pointMarks(ideasOf('Movement of people'), [{ verdict: 'partly', quote: 'Technology changes' }], 1, answer).marks).toBe(0.5);
  });

  it('gives nothing for a "given" whose quote is not in the answer', () => {
    const r = pointMarks(ideasOf('Migration is movement of people'), [{ verdict: 'given', quote: 'people move to cities' }], 1, answer);
    expect(r).toEqual({ marks: 0, evidence: null });
  });
});
