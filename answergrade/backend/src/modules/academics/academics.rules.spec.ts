import {
  PARENTS,
  codeFrom,
  dayOf,
  freeCode,
  kindLabel,
  nameKey,
  pickYear,
  schoolYear,
} from './academics.rules.js';

describe('academic structure rules', () => {
  it('puts a university at the top and a campus or college under it or at the top', () => {
    expect(PARENTS.UNIVERSITY).toEqual([null]);
    expect(PARENTS.CAMPUS).toEqual([null, 'UNIVERSITY']);
    expect(PARENTS.COLLEGE).toEqual([null, 'UNIVERSITY']);
    expect(PARENTS.DEPARTMENT).toEqual(['CAMPUS', 'COLLEGE']);
    expect(PARENTS.PROGRAMME).toEqual(['DEPARTMENT']);
    expect(PARENTS.CLASS).toEqual(['PROGRAMME']);
    expect(PARENTS.SECTION).toEqual(['CLASS']);
  });

  it('builds a code of capital letters and digits from a name', () => {
    expect(codeFrom('Class 10', 'CLASS')).toBe('CLASS10');
    expect(codeFrom('  B.Sc. (Hons) – Physics ', 'PROGRAMME')).toBe('BSCHONSPHYSICS');
    expect(codeFrom('École Supérieure', 'COLLEGE')).toBe('ECOLESUPERIEURE');
    expect(codeFrom('x'.repeat(160), 'SECTION')).toBe('X'.repeat(30));
  });

  it('uses the kind when the name leaves fewer than two usable characters', () => {
    expect(codeFrom('अनुभाग क', 'SECTION')).toBe('SECTION');
    // one letter or digit is kept behind the kind, so sections A, B and C get codes that tell them apart
    expect(codeFrom('విభాగం A', 'SECTION')).toBe('SECTIONA');
    expect(codeFrom('A', 'SECTION')).toBe('SECTIONA');
    expect(codeFrom(' b ', 'SECTION')).toBe('SECTIONB');
    expect(codeFrom('9', 'CLASS')).toBe('CLASS9');
    expect(codeFrom('कक्षा 10', 'CLASS')).toBe('10');
  });

  it('adds a number when the code is taken and never passes 30 characters', () => {
    expect(freeCode('SECTIONA', new Set())).toBe('SECTIONA');
    expect(freeCode('SECTIONA', new Set(['SECTIONA']))).toBe('SECTIONA2');
    expect(freeCode('SECTIONA', new Set(['SECTIONA', 'SECTIONA2', 'SECTIONA3']))).toBe('SECTIONA4');
    const long = 'X'.repeat(30);
    expect(freeCode(long, new Set([long]))).toBe('X'.repeat(29) + '2');
    const many = new Set([long, ...Array.from({ length: 8 }, (_, i) => 'X'.repeat(29) + (i + 2))]);
    expect(freeCode(long, many)).toBe('X'.repeat(28) + '10');
  });

  it('compares names without capitals and extra spaces', () => {
    expect(nameKey('  Section   A ')).toBe(nameKey('section a'));
    expect(nameKey('Section A')).not.toBe(nameKey('Section B'));
    expect(kindLabel('UNIVERSITY')).toBe('University');
    expect(kindLabel('SECTION')).toBe('Section');
  });

  it('names the school year from June to May', () => {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const nov = schoolYear(new Date(2026, 10, 10));
    expect([nov.name, iso(nov.startsOn), iso(nov.endsOn)]).toEqual(['2026-27', '2026-06-01', '2027-05-31']);
    expect(schoolYear(new Date(2027, 4, 31)).name).toBe('2026-27');
    expect(schoolYear(new Date(2027, 5, 1)).name).toBe('2027-28');
    expect(schoolYear(new Date(2099, 11, 1)).name).toBe('2099-00');
    expect(iso(dayOf(new Date(2026, 10, 10, 23, 59)))).toBe('2026-11-10');
  });

  it('picks the year that contains today, otherwise the newest', () => {
    const year = (name: string, from: string, to: string) => ({ name, startsOn: new Date(from), endsOn: new Date(to) });
    const years = [year('old', '2025-06-01', '2026-05-31'), year('now', '2026-06-01', '2027-05-31'), year('next', '2027-06-01', '2028-05-31')];
    expect(pickYear(years, new Date('2026-11-10'))?.name).toBe('now');
    expect(pickYear(years, new Date('2027-05-31'))?.name).toBe('now');
    expect(pickYear(years, new Date('2030-01-01'))?.name).toBe('next');
    expect(pickYear([], new Date('2026-11-10'))).toBeUndefined();
  });
});
