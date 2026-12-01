import type { DayInfo, Entries, HolidayMap } from './types'
import { calcNet, fmtDate, pad } from './workHours'

export function dayInfo(y: number, m: number, d: number, hMap?: HolidayMap): DayInfo {
  const wd = new Date(y, m - 1, d).getDay() // 0=周日 .. 6=周六
  const weekend = wd === 0 || wd === 6
  const h = (hMap || {})[`${pad(m)}-${pad(d)}`]
  if (h) return { type: h.isOffDay ? 'rest' : 'work', name: h.name, isOffDay: h.isOffDay, weekend }
  return { type: weekend ? 'rest' : 'work', weekend }
}

export function workingDaysInMonth(y: number, m: number, hMap?: HolidayMap): number {
  const days = new Date(y, m, 0).getDate()
  let n = 0
  for (let d = 1; d <= days; d++) if (dayInfo(y, m, d, hMap).type === 'work') n++
  return n
}

export interface RecommendationDay {
  date: Date
  isToday: boolean
  hMap: HolidayMap
}

export function findRecommendationDay(
  today: Date,
  entries: Entries,
  holidayMapForYear: (year: number) => HolidayMap | undefined,
): RecommendationDay | { missingYear: number } | null {
  const date = new Date(today)
  for (let offset = 0; offset <= 90; offset++) {
    const year = date.getFullYear()
    const month = date.getMonth() + 1
    const day = date.getDate()
    const hMap = holidayMapForYear(year)
    if (!hMap) return { missingYear: year }
    if (dayInfo(year, month, day, hMap).type === 'work') {
      if (offset > 0) return { date, isToday: false, hMap }
      const entry = entries[fmtDate(year, month, day)]
      if (!entry || (!entry.leave && calcNet(entry.in, entry.out) == null)) {
        return { date, isToday: true, hMap }
      }
    }
    date.setDate(day + 1)
  }
  return null
}
