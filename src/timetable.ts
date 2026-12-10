import layoutJson from '../design/layout-v3.json'

/**
 * The park's timetable (design/experience-v2.md §1 and §3, structure-v2.md §7): what happens at which minute of the
 * park's hour, the same for everyone (parkTime.ts). The pamphlet prints it, the clocks carry it as coloured dots
 * (src/site/Clocks.tsx), and the birds keep it (the exhibits read when their turn is).
 *
 *  - Every 4 minutes somewhere else: the flats, the lake, the rocks, the snowfield, the plaza.
 *  - The timetable comes first: its birds are awake for it whatever the hour of the park's day.
 *  - Each has an omen 5–10 s before, that someone who notices can read (the birds' own; omenS here).
 */
export type EventKind = 'dunlin' | 'osprey' | 'penguin' | 'crane' | 'eagle' | 'roost'

export interface TimetableEvent {
  /** minutes into the park's hour */
  minute: number
  kind: EventKind
}

const EVERY_20: [number, EventKind][] = [
  [2, 'dunlin'],
  [6, 'osprey'],
  [10, 'penguin'],
  [14, 'crane'],
  [18, 'eagle'],
]

/** the hour's events in order: the five every 20 minutes (no eagle at :58: the roost flight is at :56) */
export const TIMETABLE: TimetableEvent[] = [0, 20, 40]
  .flatMap((h) => EVERY_20.map(([m, kind]) => ({ minute: h + m, kind })))
  .filter((e) => e.minute < 56)
  .concat([{ minute: 56, kind: 'roost' }])
  .sort((a, b) => a.minute - b.minute)

/** the colour of each on the clocks' faces and in the pamphlet: something of the bird's */
export const KIND_COLOR: Record<EventKind, string> = {
  dunlin: '#a7783f', // the dunlin's brown back
  osprey: '#2f7fd0', // the water it dives into
  penguin: '#2a2a2a', // the penguin's black
  crane: '#d4302a', // the crane's red crown
  eagle: '#f2a51a', // the eagle's yellow bill
  roost: '#7b5cc4', // the evening going to the roost
}

/** how long before an event its omen begins (s) */
export const OMEN_S = 8

/** the times (seconds into the park's hour) of one kind */
export function timesOf(kind: EventKind): number[] {
  return TIMETABLE.filter((e) => e.kind === kind).map((e) => e.minute * 60)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const L = layoutJson as any
/** where each happens, and where it is seen from (layout-v3.json "events") */
export const EVENT_PLACES: { minute: number; at: [number, number]; seeFrom: string[] }[] = (L.events ?? []).map(
  (e: { min: number; at: [number, number]; see_from: string[] }) => ({ minute: e.min, at: e.at, seeFrom: e.see_from }),
)
