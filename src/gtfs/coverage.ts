// Is the imported timetable still good for today? MÁV changes its timetable every December
// (and sometimes mid-year); an old GTFS file then still "works" but lacks most trains, which
// looks like missing trains and missing live data in the app. This spots that.

import { addDays } from '../time.ts';

export type CoverageStatus =
  | 'ok'
  /** Today has far fewer trips than the busiest nearby day: a timetable change is missing. */
  | 'thin'
  /** Today is after the feed's last date. */
  | 'ended'
  /** Today is before the feed's first date. */
  | 'notStarted';

export interface Coverage {
  status: CoverageStatus;
  /** Service date checked, YYYYMMDD. */
  date: string;
  tripsToday: number;
  /** Trips on the busiest day within WINDOW days before or after today. */
  typicalTrips: number;
}

/** Days looked at on each side of today. */
export const WINDOW = 28;
/** Today below this share of the busiest nearby day = "thin". */
export const THIN_SHARE = 0.3;

/**
 * `today` and feed dates are YYYYMMDD; `tripsOn` counts trips on a date (0 outside the feed).
 * Feed dates may be missing (feed_info.txt is optional).
 */
export function timetableCoverage(
  tripsOn: (date: string) => number,
  today: string,
  feedStart: string | null,
  feedEnd: string | null,
): Coverage {
  const tripsToday = tripsOn(today);
  let typicalTrips = tripsToday;
  for (let i = 1; i <= WINDOW; i++) {
    typicalTrips = Math.max(typicalTrips, tripsOn(addDays(today, -i)), tripsOn(addDays(today, i)));
  }
  let status: CoverageStatus = 'ok';
  if (feedEnd && today > feedEnd) status = 'ended';
  else if (feedStart && today < feedStart) status = 'notStarted';
  else if (tripsToday === 0 || tripsToday < typicalTrips * THIN_SHARE) status = 'thin';
  return { status, date: today, tripsToday, typicalTrips };
}
