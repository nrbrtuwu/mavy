import { describe, expect, test } from 'bun:test';
import { timetableCoverage } from '../src/gtfs/coverage.ts';

// A feed with ~3700 trips a day until 20261212 and ~220 after (the December 2026 case).
const oldFeed = (d: string) => (d <= '20261212' ? 3700 : 220);

describe('timetableCoverage', () => {
  test('a normal day is ok', () => {
    expect(timetableCoverage(oldFeed, '20261201', '20260712', '20270512')).toEqual({
      status: 'ok',
      date: '20261201',
      tripsToday: 3700,
      typicalTrips: 3700,
    });
  });

  test('after a timetable change the old feed is thin', () => {
    const c = timetableCoverage(oldFeed, '20261214', '20260712', '20270512');
    expect(c.status).toBe('thin');
    expect(c.tripsToday).toBe(220);
    expect(c.typicalTrips).toBe(3700);
  });

  test('weekends and holidays with fewer trains are not thin', () => {
    const feed = (d: string) => (d === '20261225' ? 2100 : 3700);
    expect(timetableCoverage(feed, '20261225', null, null).status).toBe('ok');
  });

  test('a day with no trips at all is thin, even with nothing to compare', () => {
    expect(timetableCoverage(() => 0, '20261214', null, null).status).toBe('thin');
  });

  test('outside the feed dates', () => {
    expect(timetableCoverage(oldFeed, '20270601', '20260712', '20270512').status).toBe('ended');
    expect(timetableCoverage(oldFeed, '20260601', '20260712', '20270512').status).toBe('notStarted');
  });
});

import { timetableWarning } from '../web/src/lib/timetable-status.ts';

describe('timetableWarning (app text)', () => {
  test('nothing when fine or unknown', () => {
    expect(timetableWarning(null)).toBeNull();
    expect(timetableWarning({ status: 'ok', tripsToday: 3700, typicalTrips: 3700, feedEndDate: null })).toBeNull();
  });

  test('thin and ended say what is wrong', () => {
    const thin = timetableWarning({ status: 'thin', tripsToday: 232, typicalTrips: 3802, feedEndDate: '20270512' })!;
    expect(thin.title).toBe('Elavult menetrend');
    expect(thin.text).toContain('Ma csak 232 vonat');
    expect(thin.text).toContain('3802');
    const ended = timetableWarning({ status: 'ended', tripsToday: 0, typicalTrips: 0, feedEndDate: '20270512' })!;
    expect(ended.title).toBe('Lejárt a menetrend');
    expect(ended.text).toContain('2027. máj. 12.');
  });
});
