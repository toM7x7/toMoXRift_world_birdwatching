/**
 * The park clock (design/experience-v2.md §3–§4): one hour of the wall clock is one day in the park, the same for
 * everyone. Minute 0 is dawn, 4 the morning, 30 midday, 42 the evening, 57 the moonlit night.
 *
 *  - The hour is the wall clock's (UTC seconds into the hour). Japan's clock (UTC+9) has the same minute, so the park's
 *    clocks show Japan's time and the pamphlet's ":02 :06 …" are the minutes on a Japanese wall clock.
 *  - The birds' clock is the seconds into the park day (0 … 3600). Every bird is a function of that clock (bird-kit's
 *    actors are clock-relative), so whoever comes in at :40 sees what someone who came at :00 sees. At the hour the day
 *    starts again: the birds go back to their dawn, under the moonlit night's dark and the dawn's mist.
 *  - Smooth: Date.now() is read once and run on with performance.now() (a corrected system clock does not jump it).
 *
 * Development moves it (parkClock.offset, seconds; dev.tsx ?at=minute and __birdWatching.time(t)) and speeds it up
 * (parkClock.rate; ?speed=).
 */
export const DAY_S = 3600

/** development's shift (s) and speed (production: 0 and 1) */
export const parkClock = { offset: 0, rate: 1 }

const wallAtStart = Date.now() / 1000 - performance.now() / 1000

/** seconds since 1970 on the wall clock (UTC), with development's shift and speed */
export function wallSeconds(): number {
  return wallAtStart + (performance.now() / 1000) * parkClock.rate + parkClock.offset
}

/** seconds into the park day, 0 … 3600 */
export function parkSeconds(wall = wallSeconds()): number {
  return ((wall % DAY_S) + DAY_S) % DAY_S
}

/** the park day's number (the hour since 1970): what changes from day to day draws on it */
export function parkDay(wall = wallSeconds()): number {
  return Math.floor(wall / DAY_S)
}

/** Japan's clock (UTC+9, no summer time): hours 0 … 24 and minutes 0 … 60, with fractions */
export function japanTime(wall = wallSeconds()): { hours: number; minutes: number; seconds: number } {
  const s = (((wall + 9 * 3600) % 86400) + 86400) % 86400
  return { hours: s / 3600, minutes: (s % 3600) / 60, seconds: s % 60 }
}
