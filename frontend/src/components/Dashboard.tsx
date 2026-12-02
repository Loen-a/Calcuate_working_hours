import { useMemo } from 'react'
import type { Entries, HolidayMap } from '../lib/types'
import { dayInfo, type RecommendationDay } from '../lib/holidays'
import { DAILY_TARGET, fmtDate, fmtDuration, pad, parseTime } from '../lib/workHours'
import { useCountUp } from '../lib/useCountUp'
import { useMonthStats } from '../lib/useMonthStats'

interface Props {
  y: number
  m: number
  entries: Entries
  hMap?: HolidayMap
  today: Date
  recommendationDay: RecommendationDay | null
}

interface CardProps {
  label: string
  value: string
  sub?: string
  tone?: 'ink' | 'navy' | 'plum'
}

function Card({ label, value, sub, tone = 'ink' }: CardProps) {
  const valueColor =
    tone === 'navy' ? 'text-navy' : tone === 'plum' ? 'text-plum' : 'text-ink'
  return (
    <div className="bg-surface border border-rule rounded-sm p-5">
      <div className="text-[14px] uppercase tracking-[0.16em] text-ink-soft font-mono mb-2.5">
        {label}
      </div>
      <div
        className={`font-mono tabular-nums leading-tight text-[24px] ${valueColor}`}
      >
        {value}
      </div>
      {sub && (
        <div className="text-[12px] text-ink-soft mt-2.5 font-mono tabular-nums">
          {sub}
        </div>
      )}
    </div>
  )
}

export default function Dashboard({ y, m, entries, hMap, today, recommendationDay }: Props) {
  const { target, done, entered, balance, wd } = useMonthStats(y, m, entries, hMap)

  const targetDate = recommendationDay?.date
  const targetY = targetDate?.getFullYear() ?? y
  const targetM = targetDate ? targetDate.getMonth() + 1 : m
  const targetD = targetDate?.getDate() ?? 1
  const targetHMap = recommendationDay?.hMap
  const targetEntry = recommendationDay?.isToday ? entries[fmtDate(targetY, targetM, targetD)] : undefined

  const { balance: targetMonthBalance } = useMonthStats(targetY, targetM, entries, targetHMap)
  const targetInCurrentMonth = targetY === today.getFullYear() && targetM === today.getMonth() + 1
  const targetBalance = targetInCurrentMonth ? targetMonthBalance : 0

  const targetRemaining = useMemo(() => {
    if (!targetHMap) return 0
    const monthDays = new Date(targetY, targetM, 0).getDate()
    let n = 0
    for (let d = targetD; d <= monthDays; d++) {
      const e = entries[fmtDate(targetY, targetM, d)]
      if (e?.leave) continue
      if (dayInfo(targetY, targetM, d, targetHMap).type === 'work') n++
    }
    return n
  }, [targetY, targetM, targetD, entries, targetHMap])

  const savedStartMin = parseTime(targetEntry?.in)
  const startMin = savedStartMin ?? 8 * 60
  const adjustment = savedStartMin !== null
    ? targetBalance
    : targetBalance / Math.max(1, targetRemaining)
  const recommendedStart = `${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`
  const recommendedEnd = useMemo(() => {
    if (targetRemaining <= 0) return '--:--'
    const targetNet = Math.min(12, Math.max(6, DAILY_TARGET - adjustment))
    const endMin = Math.round(startMin + 90 + targetNet * 60)
    if (endMin >= 24 * 60) return '--:--'
    const eh = Math.floor(endMin / 60)
    const em = endMin % 60
    return `${pad(eh)}:${pad(em)}`
  }, [startMin, adjustment, targetRemaining])

  // 目标日标签：今天 / 周X M/D
  const dayNames = ['日', '一', '二', '三', '四', '五', '六']
  const dayLabel = recommendationDay?.isToday
    ? '今天'
    : targetDate && `周${dayNames[targetDate.getDay()]} ${targetM}/${targetD}`

  const surplus = balance >= 0
  const animated = useCountUp(balance)

  return (
    <section>
      <div className="bg-surface border border-rule rounded-sm p-5 mb-3">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[13px] uppercase tracking-[0.16em] text-ink-soft font-mono">
            推荐上下班
          </span>
          <span className="text-[11px] uppercase tracking-[0.18em] text-ink-soft font-mono">
            {dayLabel}
          </span>
        </div>
        <div className="flex items-baseline gap-3 font-display font-medium tabular-nums leading-none text-[36px] sm:text-[44px]">
          <span className="text-ink">{recommendedStart}</span>
          <span className="text-ink-soft text-[24px] sm:text-[28px]">→</span>
          <span
            className={
              recommendedEnd === '--:--' ? 'text-ink-soft' : 'text-ink'
            }
          >
            {recommendedEnd}
          </span>
        </div>
        {recommendedEnd !== '--:--' && targetRemaining > 0 && (
          <div className="text-[12px] text-ink-soft mt-3 font-mono tabular-nums">
            9h 标准 · {savedStartMin === null ? '分摊' : '当月余额'} {adjustment >= 0 ? '+' : '−'}
            {fmtDuration(Math.abs(adjustment))} · 还剩{' '}
            {targetRemaining} 个工作日
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card
          label="当月目标"
          value={fmtDuration(target)}
          sub={`${wd} 工作日 × ${fmtDuration(DAILY_TARGET)}`}
        />
        <Card
          label="已完成"
          value={fmtDuration(done)}
          sub={`已录入 ${entered} 天`}
        />
        <Card
          label={surplus ? '盈余' : '缺口'}
          value={`${surplus ? '+' : '−'}${fmtDuration(Math.abs(animated))}`}
          tone={surplus ? 'navy' : 'plum'}
          sub={`按已录入 × ${fmtDuration(DAILY_TARGET)}`}
        />
        <Card label="工作日" value={`${entered}/${wd}`} sub="计入 / 本月工作日" />
      </div>
    </section>
  )
}
