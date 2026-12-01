export interface WorkEntry {
  in: string | null  // "HH:MM" 或尚未填写
  out: string | null // "HH:MM" 或尚未填写
  counts?: boolean // true=计入工时；rest day 默认 false，workday 默认 true
  leave?: boolean // true=请假（全天），不参与计算、不贡献盈余缺口
}
export type Entries = Record<string, WorkEntry> // "YYYY-MM-DD" -> entry

export type Theme = 'cool' | 'teal'
export type HolidaySource = 'cache' | 'remote' | 'builtin' | 'fallback'

export interface HolidayInfo {
  name: string
  isOffDay: boolean
}
export type HolidayMap = Record<string, HolidayInfo> // "MM-DD" -> info

export interface DayInfo {
  type: 'work' | 'rest'
  name?: string
  isOffDay?: boolean
  weekend: boolean
}
