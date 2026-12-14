// Whether the server's timetable still covers today (GET /api/health, gtfs.coverage). An old
// GTFS file after MÁV's timetable change lacks most trains; the app then says so (Screen).
// Asked once at start-up and then every hour; a failed request just leaves the last answer.

import { useSyncExternalStore } from "react"
import { api } from "./api"

export type CoverageStatus = "ok" | "thin" | "ended" | "notStarted"

export interface TimetableStatus {
  status: CoverageStatus
  tripsToday: number
  typicalTrips: number
  feedEndDate: string | null
}

interface Health {
  gtfs: {
    feedEndDate: string | null
    coverage?: { status: CoverageStatus; tripsToday: number; typicalTrips: number }
  } | null
}

const EVERY_MS = 60 * 60 * 1000

let current: TimetableStatus | null = null
const listeners = new Set<() => void>()
let started = false

async function check() {
  try {
    const h = await api<Health>("/api/health")
    const c = h.gtfs?.coverage
    current = c ? { ...c, feedEndDate: h.gtfs?.feedEndDate ?? null } : null
    listeners.forEach((l) => l())
  } catch {
    // offline or server down: keep the last answer
  }
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true
    void check()
    window.setInterval(check, EVERY_MS)
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** null until known, or when the server does not report coverage. */
export function useTimetableStatus(): TimetableStatus | null {
  return useSyncExternalStore(subscribe, () => current)
}

/** "2027. máj. 12." from "20270512". */
function dateText(ymd: string): string {
  const months = ["jan.", "febr.", "márc.", "ápr.", "máj.", "jún.", "júl.", "aug.", "szept.", "okt.", "nov.", "dec."]
  return `${ymd.slice(0, 4)}. ${months[Number(ymd.slice(4, 6)) - 1]} ${Number(ymd.slice(6, 8))}.`
}

/** The warning text, or null when the timetable is fine. */
export function timetableWarning(s: TimetableStatus | null): { title: string; text: string } | null {
  if (!s || s.status === "ok") return null
  const fix = "Tölts le friss GTFS-t a MÁV-tól, és töltsd be újra a menetrendet."
  if (s.status === "ended") {
    const end = s.feedEndDate ? ` (utolsó napja: ${dateText(s.feedEndDate)})` : ""
    return { title: "Lejárt a menetrend", text: `A betöltött menetrend már nem érvényes${end}. ${fix}` }
  }
  if (s.status === "notStarted") {
    return { title: "Még nem érvényes menetrend", text: `A betöltött menetrend a mai napra még nem érvényes. ${fix}` }
  }
  return {
    title: "Elavult menetrend",
    text: `Ma csak ${s.tripsToday} vonat szerepel benne (a környező napokon ${s.typicalTrips}), valószínűleg kimaradt egy MÁV-menetrendváltás. A hiányzó vonatok és késéseik nem látszanak. ${fix}`,
  }
}
