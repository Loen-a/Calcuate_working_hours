import { useEffect, useMemo, useRef, useState } from 'react'
import type { Entries, Theme, WorkEntry } from './lib/types'
import { dayInfo, findRecommendationDay } from './lib/holidays'
import { calcNet, fmtDate } from './lib/workHours'
import {
  deleteEntry,
  downloadBackup,
  getEntries,
  getHolidays,
  getPreferences,
  importBackup,
  putEntry,
  putPreferences,
  type HolidayApiResponse,
} from './lib/api'
import { useAppliedTheme } from './lib/useTheme'
import Header from './components/Header'
import Dashboard from './components/Dashboard'
import TrendChart from './components/TrendChart'
import Calendar from './components/Calendar'
import EntryModal from './components/EntryModal'

function loadHolidayYear(year: number, requests: Map<number, Promise<HolidayApiResponse>>) {
  const pending = requests.get(year)
  if (pending) return pending
  const request = getHolidays(year)
    .then((result) => {
      if (result.source === 'fallback') requests.delete(year)
      return result
    })
    .catch((error) => {
      requests.delete(year)
      throw error
    })
  requests.set(year, request)
  return request
}

export default function App() {
  const now = new Date()
  const todayY = now.getFullYear()
  const [viewY, setViewY] = useState(todayY)
  const [viewM, setViewM] = useState(now.getMonth() + 1)
  const viewYRef = useRef(todayY)
  const holidayRequestGeneration = useRef(0)
  const holidayRequests = useRef(new Map<number, Promise<HolidayApiResponse>>())
  const mutationRef = useRef<'entry' | 'theme' | 'import' | null>(null)
  const [entries, setEntries] = useState<Entries>({})
  const [holidaysByYear, setHolidaysByYear] = useState<Partial<Record<number, HolidayApiResponse>>>({})
  const [theme, setTheme] = useState<Theme | null>(null)
  const [mutationKind, setMutationKind] = useState<'entry' | 'theme' | 'import' | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [recoveryError, setRecoveryError] = useState('')
  const [modalDate, setModalDate] = useState<string | null>(null)

  const holidayMapForYear = (year: number) => holidaysByYear[year]?.holidays
  const hMap = holidayMapForYear(viewY)
  const holidaySource = holidaysByYear[viewY]?.source ?? null
  let adjacentCalendarYear: number | null = null
  if (viewM === 12) adjacentCalendarYear = viewY + 1
  if (viewM === 1 && new Date(viewY, 0, 1).getDay() !== 1) adjacentCalendarYear = viewY - 1
  const unloadedCalendarYear = adjacentCalendarYear !== null && !holidayMapForYear(adjacentCalendarYear)
    ? adjacentCalendarYear
    : null

  const recommendation = findRecommendationDay(now, entries, holidayMapForYear)
  const missingRecommendationYear = recommendation && 'missingYear' in recommendation && recommendation.missingYear !== todayY
    ? recommendation.missingYear
    : null
  const importBusy = mutationKind === 'import'

  useAppliedTheme(theme)

  const runMutation = async <T,>(
    kind: 'entry' | 'theme' | 'import',
    action: () => Promise<T>,
  ): Promise<T> => {
    if (mutationRef.current !== null) throw new Error('正在处理其他数据操作，请稍候')
    mutationRef.current = kind
    setMutationKind(kind)
    try {
      return await action()
    } finally {
      mutationRef.current = null
      setMutationKind(null)
    }
  }

  useEffect(() => {
    let alive = true
    Promise.all([getEntries(), getPreferences()])
      .then(([loadedEntries, preferences]) => {
        if (!alive) return
        setEntries(loadedEntries)
        setTheme(preferences.theme)
        setLoading(false)
      })
      .catch((error) => {
        if (!alive) return
        setLoadError(error instanceof Error ? error.message : String(error))
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (importBusy) return
    let alive = true
    const generation = holidayRequestGeneration.current
    const years = new Set([todayY, viewY])
    if (missingRecommendationYear !== null) years.add(missingRecommendationYear)
    if (unloadedCalendarYear !== null) years.add(unloadedCalendarYear)
    for (const year of years) {
      loadHolidayYear(year, holidayRequests.current)
        .then((result) => {
          if (!alive || generation !== holidayRequestGeneration.current) return
          setHolidaysByYear((prev) => prev[year] === result ? prev : { ...prev, [year]: result })
        })
        .catch((error) => {
          if (!alive || generation !== holidayRequestGeneration.current || viewYRef.current !== year) return
          setLoadError(error instanceof Error ? error.message : String(error))
        })
    }
    return () => {
      alive = false
    }
  }, [todayY, viewY, missingRecommendationYear, unloadedCalendarYear, importBusy])

  const navMonth = (delta: number) => {
    if (mutationRef.current === 'import') return
    let nm = viewM + delta
    let ny = viewY
    if (nm < 1) {
      nm = 12
      ny--
    } else if (nm > 12) {
      nm = 1
      ny++
    }
    viewYRef.current = ny
    setModalDate(null)
    setViewY(ny)
    setViewM(nm)
  }
  const goToday = () => {
    if (mutationRef.current === 'import') return
    const t = new Date()
    viewYRef.current = t.getFullYear()
    setModalDate(null)
    setViewY(t.getFullYear())
    setViewM(t.getMonth() + 1)
  }

  const handlePick = (date: string) => {
    if (mutationRef.current === 'import') return
    const [py, pm] = date.split('-').map(Number)
    if (py !== viewY || pm !== viewM) {
      viewYRef.current = py
      setModalDate(null)
      setViewY(py)
      setViewM(pm)
      return
    }
    setModalDate(date)
  }

  const upsert = async (date: string, entry: WorkEntry | null) => {
    await runMutation('entry', async () => {
      if (entry) {
        const saved = await putEntry(date, entry)
        setEntries((prev) => ({ ...prev, [date]: saved }))
      } else {
        await deleteEntry(date)
        setEntries((prev) => {
          const next = { ...prev }
          delete next[date]
          return next
        })
      }
    })
  }

  const handleThemeToggle = async () => {
    if (mutationRef.current !== null) return
    const nextTheme: Theme = theme === 'cool' ? 'teal' : 'cool'
    try {
      const saved = await runMutation('theme', () => putPreferences(nextTheme))
      setTheme(saved.theme)
    } catch (error) {
      window.alert('主题保存失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }

  const handleExport = () => downloadBackup()

  const handleImport = async (file: File) => {
    if (mutationRef.current !== null) return
    if (
      Object.keys(entries).length > 0 &&
      !window.confirm('导入会覆盖数据库中的现有数据，确定？')
    ) return
    if (mutationRef.current !== null) return
    try {
      const summary = await runMutation('import', async () => {
        const imported = await importBackup(file)
        try {
          const reloadYear = viewYRef.current
          const holidayGeneration = ++holidayRequestGeneration.current
          const requests = new Map<number, Promise<HolidayApiResponse>>()
          holidayRequests.current = requests
          const years = [...new Set([new Date().getFullYear(), reloadYear])]
          const [loadedEntries, preferences, loadedHolidays] = await Promise.all([
            getEntries(),
            getPreferences(),
            Promise.all(years.map(async (year) => [year, await loadHolidayYear(year, requests)] as const)),
          ])
          if (
            holidayGeneration !== holidayRequestGeneration.current ||
            viewYRef.current !== reloadYear
          ) throw new Error('查看年份已变化，无法提交重新读取的数据')
          setEntries(loadedEntries)
          setTheme(preferences.theme)
          setHolidaysByYear(Object.fromEntries(loadedHolidays))
        } catch (error) {
          setRecoveryError(error instanceof Error ? error.message : String(error))
          return null
        }
        return imported
      })
      if (summary !== null) window.alert('导入成功，共 ' + summary.entries + ' 条记录')
    } catch (error) {
      window.alert('导入失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }

  const note = holidaySource === null
    ? '正在加载节假日数据 · 数据存于本地数据库'
    : holidaySource === 'fallback'
      ? `${viewY} 年节假日数据未获取到，已按周末推断 · 数据存于本地数据库`
      : holidaySource === 'builtin'
        ? `${viewY} 年节假日数据: 内置数据 · 数据存于本地数据库`
        : holidaySource === 'cache'
          ? '节假日数据（本地缓存） · 数据存于本地数据库'
          : '节假日数据: holiday-cn · 数据存于本地数据库'

  // 提醒：当月、已过去的（不含今天）工作日里没打卡的日期
  const missedPast: string[] = useMemo(() => {
    const t = new Date()
    if (viewY !== t.getFullYear() || viewM !== t.getMonth() + 1) return []
    if (!hMap) return []
    const list: string[] = []
    for (let d = 1; d < t.getDate(); d++) {
      if (dayInfo(viewY, viewM, d, hMap).type === 'work') {
        const e = entries[fmtDate(viewY, viewM, d)]
        if (e?.leave) continue // skip leave days
        if (!e || calcNet(e.in, e.out) == null) list.push(fmtDate(viewY, viewM, d))
      }
    }
    return list
  }, [viewY, viewM, hMap, entries])

  if (recoveryError) {
    return (
      <div className="min-h-screen grid place-items-center text-plum px-6 text-center">
        导入已完成，但重新读取失败：{recoveryError}。请刷新页面或重新连接本地数据库。
      </div>
    )
  }
  if (loadError) {
    return (
      <div className="min-h-screen grid place-items-center text-plum">
        无法连接本地数据库：{loadError}
      </div>
    )
  }
  if (loading || theme === null) {
    return <div className="min-h-screen grid place-items-center">正在连接本地数据库…</div>
  }

  return (
    <div className="min-h-screen">
      <Header
        y={viewY}
        m={viewM}
        theme={theme}
        themeBusy={mutationKind !== null}
        importBusy={importBusy}
        onPrev={() => navMonth(-1)}
        onNext={() => navMonth(1)}
        onToday={goToday}
        onThemeToggle={handleThemeToggle}
        onExport={handleExport}
        onImport={handleImport}
      />
      <main className="max-w-5xl mx-auto px-8 py-12 sm:py-16">
        <Dashboard
          y={viewY}
          m={viewM}
          entries={entries}
          hMap={hMap}
          today={now}
          recommendationDay={recommendation && 'date' in recommendation ? recommendation : null}
        />
        <div className="my-10 h-px bg-rule" />
        <TrendChart y={viewY} m={viewM} entries={entries} hMap={hMap} />
        <div className="mt-10 mb-4 h-px bg-rule" />
        <Calendar y={viewY} m={viewM} entries={entries} holidayMapForYear={holidayMapForYear} onPick={handlePick} />
        {missedPast.length > 0 && (
          <div className="mt-5 flex items-start gap-3 bg-ochre/10 border border-ochre/30 rounded-sm px-4 py-3">
            <span className="text-ochre font-mono uppercase tracking-[0.14em] text-[11px] font-medium shrink-0 mt-0.5">
              提醒
            </span>
            <span className="text-ink text-[13px] font-mono tabular-nums">
              本月还有 {missedPast.length} 个工作日未打卡：
              {missedPast
                .slice(0, 5)
                .map((d) => d.slice(5))
                .join('、')}
              {missedPast.length > 5 && ` 等 ${missedPast.length} 个`}
            </span>
          </div>
        )}
        <p className="text-center text-[13px] tracking-wide text-ink-soft mt-6 font-mono">{note}</p>
      </main>
      {modalDate && hMap && (
        <EntryModal
          date={modalDate}
          entry={entries[modalDate]}
          isRestDay={dayInfo(viewY, viewM, parseInt(modalDate.split('-')[2], 10), hMap).type === 'rest'}
          externalBusy={mutationKind !== null}
          onClose={() => setModalDate(null)}
          onSave={async (e) => {
            await upsert(modalDate, e)
            setModalDate(null)
          }}
          onDelete={async () => {
            await upsert(modalDate, null)
            setModalDate(null)
          }}
        />
      )}
    </div>
  )
}
