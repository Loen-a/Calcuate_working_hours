import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as api from './lib/api'

vi.mock('./lib/api')

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const testToday = new Date(2026, 6, 15, 8, 30)
const currentYear = testToday.getFullYear()
const currentMonth = String(testToday.getMonth() + 1).padStart(2, '0')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(testToday)
  vi.resetAllMocks()
  vi.mocked(api.getEntries).mockResolvedValue({})
  vi.mocked(api.getPreferences).mockResolvedValue({ theme: 'teal' })
  vi.mocked(api.getHolidays).mockImplementation(async (year) => ({
    year,
    holidays: {},
    source: 'cache',
  }))
  vi.mocked(api.importBackup).mockResolvedValue({ version: 1, entries: 0, holidayYears: 1 })
  vi.mocked(api.putPreferences).mockResolvedValue({ theme: 'cool' })
  vi.spyOn(window, 'alert').mockImplementation(() => undefined)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => vi.useRealTimers())

it.each([
  { date: new Date(2026, 11, 1), holidayYear: 2027, holidayDate: '01-01', isOffDay: true, label: '1 休' },
  { date: new Date(2027, 0, 15), holidayYear: 2026, holidayDate: '12-31', isOffDay: false, label: '31 班' },
])('跨年日期格显示相邻年份的节假日标志 $label', async ({ date, holidayYear, holidayDate, isOffDay, label }) => {
  vi.setSystemTime(date)
  vi.mocked(api.getHolidays).mockImplementation(async (year) => ({
    year,
    holidays: year === holidayYear ? { [holidayDate]: { name: '节假日安排', isOffDay } } : {},
    source: 'builtin',
  }))

  render(<App />)

  expect(await screen.findByRole('cell', { name: label })).toBeInTheDocument()
})

it('loads all persistent state from the backend before showing the app', async () => {
  render(<App />)

  expect(screen.getByText('正在连接本地数据库…')).toBeInTheDocument()
  expect(await screen.findByText('Workhours')).toBeInTheDocument()
  expect(api.getEntries).toHaveBeenCalledOnce()
  expect(api.getPreferences).toHaveBeenCalledOnce()
  expect(api.getHolidays).toHaveBeenCalled()
  expect(document.documentElement).toHaveAttribute('data-theme', 'teal')
})

it('ignores an older holiday response after the post-import reload starts', async () => {
  const initialHoliday = deferred<api.HolidayApiResponse>()
  const importedHoliday = deferred<api.HolidayApiResponse>()
  vi.mocked(api.getHolidays)
    .mockReturnValueOnce(initialHoliday.promise)
    .mockReturnValueOnce(importedHoliday.promise)

  render(<App />)
  await screen.findByText('Workhours')

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(fileInput, {
    target: { files: [new File(['{}'], 'backup.json', { type: 'application/json' })] },
  })
  await waitFor(() => expect(api.getHolidays).toHaveBeenCalledTimes(2))

  await act(async () => {
    importedHoliday.resolve({
      year: currentYear,
      holidays: { [`${currentMonth}-01`]: { name: '导入后数据', isOffDay: true } },
      source: 'cache',
    })
  })
  expect(await screen.findByText('导入后数据')).toBeInTheDocument()

  await act(async () => {
    initialHoliday.resolve({
      year: currentYear,
      holidays: { [`${currentMonth}-01`]: { name: '过期数据', isOffDay: true } },
      source: 'remote',
    })
  })
  expect(screen.queryByText('过期数据')).not.toBeInTheDocument()
  expect(screen.getByText('导入后数据')).toBeInTheDocument()
})

it('blocks year and persistent actions during import and reloads the viewed year', async () => {
  const importing = deferred<{ version: number; entries: number; holidayYears: number }>()
  vi.mocked(api.importBackup).mockReturnValue(importing.promise)

  const { container } = render(<App />)
  await screen.findByText('Workhours')
  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
  const previousButton = screen.getByRole('button', { name: '上一月' })
  const nextButton = screen.getByRole('button', { name: '下一月' })
  const themeButton = screen.getByRole('button', { name: '青绿' })

  for (let i = 1; i < new Date().getMonth() + 1; i++) fireEvent.click(previousButton)

  await act(async () => {
    fireEvent.click(previousButton)
    fireEvent.change(fileInput, {
      target: { files: [new File(['{}'], 'backup.json', { type: 'application/json' })] },
    })
    fireEvent.click(nextButton)
    fireEvent.click(themeButton)
    fireEvent.click(container.querySelector('tbody td')!)
  })

  expect(api.importBackup).toHaveBeenCalledOnce()
  expect(api.putPreferences).not.toHaveBeenCalled()
  expect(nextButton).toBeDisabled()
  expect(themeButton).toBeDisabled()
  expect(screen.queryByText('Entry')).not.toBeInTheDocument()

  await act(async () => {
    importing.resolve({ version: 1, entries: 0, holidayYears: 1 })
  })
  await waitFor(() => expect(api.getHolidays).toHaveBeenLastCalledWith(currentYear - 1))
})

it('does not start import while another persistent mutation is active', async () => {
  const savingTheme = deferred<{ theme: 'cool' }>()
  vi.mocked(api.putPreferences).mockReturnValue(savingTheme.promise)

  const { container } = render(<App />)
  await screen.findByText('Workhours')

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '青绿' }))
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [new File(['{}'], 'backup.json', { type: 'application/json' })] },
    })
  })

  expect(api.putPreferences).toHaveBeenCalledOnce()
  expect(api.importBackup).not.toHaveBeenCalled()

  await act(async () => {
    savingTheme.resolve({ theme: 'cool' })
  })
})

it('blocks the app when upload succeeds but authoritative reload fails', async () => {
  vi.mocked(api.getEntries)
    .mockResolvedValueOnce({ '2026-07-01': { in: '08:00', out: '18:30' } })
    .mockRejectedValueOnce(new Error('数据库连接已断开'))

  const { container } = render(<App />)
  await screen.findByText('Workhours')

  fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, {
    target: { files: [new File(['{}'], 'backup.json', { type: 'application/json' })] },
  })

  expect(
    await screen.findByText(/导入已完成，但重新读取失败.*数据库连接已断开.*刷新.*重新连接/),
  ).toBeInTheDocument()
  expect(screen.queryByText('Workhours')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '导入' })).not.toBeInTheDocument()
  expect(window.alert).not.toHaveBeenCalledWith(expect.stringContaining('导入失败'))
})

describe('分开打卡', () => {
  function fillWithCurrentTime(field: '上班 · In' | '下班 · Out') {
    fireEvent.click(screen.getByRole('button', { name: field }))
    fireEvent.click(screen.getByRole('button', { name: '现在' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
  }

  beforeEach(() => {
    vi.mocked(api.putEntry).mockImplementation(async (_date, entry) => entry)
  })

  it.each([
    { previousEnd: '18:38', expectedEnd: '18:52' },
    { previousEnd: '18:22', expectedEnd: '19:08' },
  ])('只保存今天的上班时间时用当月余额推荐 $expectedEnd', async ({ previousEnd, expectedEnd }) => {
    vi.setSystemTime(new Date(2026, 11, 2, 8, 30))
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-12-01': { in: '08:00', out: previousEnd },
      '2026-12-02': { in: '08:30', out: null },
      '2026-11-30': { in: '08:00', out: '17:30' },
    })

    render(<App />)
    await screen.findByText(/节假日数据（本地缓存）/)

    const recommendation = within(screen.getByText('推荐上下班').parentElement!.parentElement!)
    expect(recommendation.getByText('今天')).toBeInTheDocument()
    expect(recommendation.getByText('08:30')).toBeInTheDocument()
    expect(recommendation.getByText(expectedEnd)).toBeInTheDocument()
    expect(screen.getByText('已录入 1 天')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '上一月' }))
    expect(screen.getByText('2026 · 11')).toBeInTheDocument()
    expect(recommendation.getByText(expectedEnd)).toBeInTheDocument()
  })

  it('保存当天上班时间后更新推荐，重新加载后补齐下班', async () => {
    vi.mocked(api.putEntry).mockImplementation(async (date, entry) => {
      vi.mocked(api.getEntries).mockResolvedValue({ [date]: entry })
      return entry
    })

    const { unmount } = render(<App />)
    await screen.findByText(/节假日数据（本地缓存）/)
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('cell', { name: '15' }))
    fillWithCurrentTime('上班 · In')

    const save = screen.getByRole('button', { name: '保存' })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await screen.findByText('19:00')
    expect(api.putEntry).toHaveBeenLastCalledWith('2026-07-15', {
      in: '08:30', out: null, counts: true,
    })
    expect(screen.getByText('08:30')).toBeInTheDocument()
    expect(screen.getAllByText('今天')).toHaveLength(2)
    expect(screen.getByText('已录入 0 天')).toBeInTheDocument()
    expect(screen.getByText('待补下班')).toBeInTheDocument()

    unmount()
    render(<App />)
    await screen.findByText(/节假日数据（本地缓存）/)
    expect(screen.getByText('08:30')).toBeInTheDocument()
    expect(screen.getByText('19:00')).toBeInTheDocument()
    expect(screen.getAllByText('今天')).toHaveLength(2)

    const today = screen.getByRole('cell', { name: /^15/ })
    fireEvent.click(within(today).getByText('待补下班'))
    expect(screen.getByRole('button', { name: '上班 · In' })).toHaveTextContent('08:30')
    expect(screen.getByRole('button', { name: '下班 · Out' })).toHaveTextContent('--:--')
    vi.setSystemTime(new Date(2026, 6, 15, 19, 0))
    fillWithCurrentTime('下班 · Out')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('周四 7/16')).toBeInTheDocument()
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()
    expect(screen.getByText('已录入 1 天')).toBeInTheDocument()
    expect(screen.queryByText('待补下班')).not.toBeInTheDocument()
  })

  it('清除上班时间后可以只保存下班时间，重新补填时检查先后顺序', async () => {
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-15': { in: '08:30', out: '19:00', counts: true },
    })

    render(<App />)
    await screen.findByText('周四 7/16')
    fireEvent.click(screen.getByRole('cell', { name: /^15/ }))
    fireEvent.click(screen.getByRole('button', { name: '上班 · In' }))
    fireEvent.click(screen.getByRole('button', { name: '清除' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await screen.findByText('待补上班')
    expect(api.putEntry).toHaveBeenLastCalledWith('2026-07-15', {
      in: null, out: '19:00', counts: true,
    })
    expect(screen.getAllByText('今天')).toHaveLength(2)
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()
    expect(screen.getByText('已录入 0 天')).toBeInTheDocument()

    fireEvent.click(screen.getByText('待补上班'))
    expect(screen.getByRole('button', { name: '下班 · Out' })).toHaveTextContent('19:00')
    vi.setSystemTime(new Date(2026, 6, 15, 20, 0))
    fillWithCurrentTime('上班 · In')
    expect(screen.getByText(/下班时间需晚于上班时间/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  })

  it('修改单边记录保存失败时保留输入和原推荐，重试成功后更新', async () => {
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-15': { in: '08:30', out: null, counts: true },
    })
    vi.mocked(api.putEntry).mockRejectedValueOnce(new Error('数据库写入失败'))

    render(<App />)
    await screen.findByText('19:00')
    fireEvent.click(screen.getByText('待补下班'))
    vi.setSystemTime(new Date(2026, 6, 15, 9, 0))
    fillWithCurrentTime('上班 · In')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('数据库写入失败')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上班 · In' })).toHaveTextContent('09:00')
    expect(screen.getByText('19:00')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('19:30')).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getAllByText('今天')).toHaveLength(2)
  })

  it('过去工作日缺下班时间仍显示漏打卡提醒', async () => {
    vi.setSystemTime(new Date(2026, 6, 3, 8, 30))
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-01': { in: '08:00', out: '18:30', counts: true },
      '2026-07-02': { in: '08:30', out: null, counts: true },
    })

    render(<App />)

    expect(await screen.findByText('本月还有 1 个工作日未打卡：07-02')).toBeInTheDocument()
    expect(screen.getByText('待补下班')).toBeInTheDocument()
    expect(screen.getByText('已录入 1 天')).toBeInTheDocument()
  })

  it('休息日单边记录仍推荐下一工作日，补齐且计入后累计补时长', async () => {
    vi.setSystemTime(new Date(2026, 6, 18, 11, 40))
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-18': { in: '08:30', out: null, counts: false },
    })

    render(<App />)
    await screen.findByText('周一 7/20')
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()
    expect(screen.getByText('已录入 0 天')).toBeInTheDocument()

    fireEvent.click(screen.getByText('待补下班'))
    fillWithCurrentTime('下班 · Out')
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('已录入 1 天')).toBeInTheDocument()
    const saturday = screen.getByRole('cell', { name: /^18/ })
    expect(within(saturday).getByText('3小时')).toBeInTheDocument()
    expect(within(saturday).getByText('有效')).toBeInTheDocument()
  })

  it('调休日仍推荐今天，结果跨午夜时留空，请假后切到下一工作日', async () => {
    vi.setSystemTime(new Date(2026, 6, 18, 14, 0))
    vi.mocked(api.getHolidays).mockResolvedValue({
      year: 2026,
      holidays: { '07-18': { name: '调休上班', isOffDay: false } },
      source: 'cache',
    })
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-18': { in: '14:00', out: null, counts: true },
    })

    render(<App />)
    await screen.findByText('调休上班')
    expect(screen.getAllByText('今天')).toHaveLength(2)
    expect(screen.getByText('14:00')).toBeInTheDocument()
    expect(screen.getByText('--:--')).toBeInTheDocument()

    fireEvent.click(screen.getByText('待补下班'))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('周一 7/20')).toBeInTheDocument()
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()
    expect(screen.getByText('已录入 0 天')).toBeInTheDocument()
    expect(screen.getByText('假')).toBeInTheDocument()
    expect(screen.queryByText('待补下班')).not.toBeInTheDocument()
  })

  it.each([
    { day: 3, holiday: '调休上班', isOffDay: false, label: '今天', start: '08:30', end: '19:00' },
    { day: 5, holiday: '工作日放假', isOffDay: true, label: '周二 1/6', start: '08:00', end: '18:30' },
  ])('查看上一年时仍按当天的$holiday安排推荐', async ({ day, holiday, isOffDay, label, start, end }) => {
    vi.setSystemTime(new Date(2026, 0, day, 8, 30))
    vi.mocked(api.getEntries).mockResolvedValue({
      [`2026-01-0${day}`]: { in: '08:30', out: null },
    })
    vi.mocked(api.getHolidays).mockImplementation(async (year) => ({
      year,
      holidays: year === 2026
        ? { [`01-0${day}`]: { name: holiday, isOffDay } }
        : { '12-25': { name: '上年节假日', isOffDay: true } },
      source: 'cache',
    }))

    render(<App />)
    await screen.findByText(holiday)
    fireEvent.click(screen.getByRole('button', { name: '上一月' }))
    await screen.findByText('上年节假日')

    const recommendation = within(screen.getByText('推荐上下班').parentElement!.parentElement!)
    expect(recommendation.getByText(label)).toBeInTheDocument()
    expect(recommendation.getByText(start)).toBeInTheDocument()
    expect(recommendation.getByText(end)).toBeInTheDocument()
  })

  it('跨年推荐按下一年的法定假期及调休上班安排选日', async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 19, 0))
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-12-31': { in: '08:00', out: '18:30' },
    })
    vi.mocked(api.getHolidays).mockImplementation(async (year): Promise<api.HolidayApiResponse> => ({
      year,
      holidays: year === 2027 ? {
        '01-01': { name: '元旦', isOffDay: true },
        '01-02': { name: '调休上班', isOffDay: false },
      } : {},
      source: 'cache',
    }))

    render(<App />)

    expect(await screen.findByText('周六 1/2')).toBeInTheDocument()
    expect(screen.getByText('18:30')).toBeInTheDocument()
  })

  it('导入备份后按更新后的当天节假日推荐，即使正在查看上一年', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 8, 30))
    let imported = false
    vi.mocked(api.getHolidays).mockImplementation(async (year): Promise<api.HolidayApiResponse> => ({
      year,
      holidays: year === 2026
        ? { '01-05': { name: '当天安排', isOffDay: imported } }
        : { '12-25': { name: '上年节假日', isOffDay: true } },
      source: 'cache',
    }))
    vi.mocked(api.importBackup).mockImplementation(async () => {
      imported = true
      return { version: 1, entries: 0, holidayYears: 2 }
    })

    const { container } = render(<App />)
    await screen.findByText('当天安排')
    fireEvent.click(screen.getByRole('button', { name: '上一月' }))
    await screen.findByText('上年节假日')

    const recommendation = within(screen.getByText('推荐上下班').parentElement!.parentElement!)
    expect(recommendation.getByText('今天')).toBeInTheDocument()
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [new File(['{}'], 'backup.json', { type: 'application/json' })] },
    })

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('导入成功')))
    expect(recommendation.getByText('周二 1/6')).toBeInTheDocument()
  })

  it('重新查看采用过周末推断的年份时可取得节假日数据', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 8, 30))
    let available = false
    vi.mocked(api.getHolidays).mockImplementation(async (year): Promise<api.HolidayApiResponse> => {
      if (year === 2026) return { year, holidays: {}, source: 'cache' }
      if (!available) return { year, holidays: {}, source: 'fallback' }
      return { year, holidays: { '12-25': { name: '恢复后的节假日', isOffDay: true } }, source: 'remote' }
    })

    render(<App />)
    await screen.findByText(/节假日数据（本地缓存）/)
    const previous = screen.getByRole('button', { name: '上一月' })
    fireEvent.click(previous)
    await screen.findByText(/2025 年节假日数据未获取到/)
    fireEvent.click(screen.getByRole('button', { name: '今天' }))
    available = true
    fireEvent.click(previous)

    expect(await screen.findByText('恢复后的节假日')).toBeInTheDocument()
  })

  it('节假日请求期间选择周末日期仍按休息日默认值保存', async () => {
    vi.setSystemTime(new Date(2026, 6, 18, 8, 30))
    const holidays = deferred<api.HolidayApiResponse>()
    vi.mocked(api.getHolidays).mockReturnValue(holidays.promise)
    render(<App />)
    fireEvent.click(await screen.findByRole('cell', { name: '18' }))

    await act(async () => {
      holidays.resolve({ year: 2026, holidays: {}, source: 'cache' })
    })
    const counts = screen.getByRole('checkbox')
    expect(screen.getByText('计入工时')).toBeInTheDocument()
    expect(counts).not.toBeChecked()
    fillWithCurrentTime('上班 · In')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await screen.findByText('待补下班')
    expect(api.putEntry).toHaveBeenLastCalledWith('2026-07-18', {
      in: '08:30', out: null, counts: false,
    })
  })

  it('下班单边记录请假再撤销后仍待补上班', async () => {
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-07-15': { in: null, out: '18:30', counts: true },
    })

    render(<App />)
    await screen.findByText(/节假日数据（本地缓存）/)
    fireEvent.click(screen.getByText('待补上班'))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    fireEvent.click(await screen.findByText('假'))
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: '上班 · In' })).toHaveTextContent('--:--')
    expect(screen.getByRole('button', { name: '下班 · Out' })).toHaveTextContent('18:30')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByText('待补上班')).toBeInTheDocument()
    expect(screen.getByText('已录入 0 天')).toBeInTheDocument()
  })

  it('历史月份只有单边记录时不显示累计走势图', async () => {
    vi.mocked(api.getEntries).mockResolvedValue({
      '2026-06-15': { in: '08:30', out: null },
    })

    render(<App />)
    await screen.findByText('Trend')
    fireEvent.click(screen.getByRole('button', { name: '上一月' }))
    await screen.findByText('待补下班')
    expect(screen.queryByText('Trend')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('待补下班'))
    vi.setSystemTime(new Date(2026, 6, 15, 19, 0))
    fillWithCurrentTime('下班 · Out')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('Trend')).toBeInTheDocument()
  })
})
