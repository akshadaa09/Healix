import type { Medicine, UserData } from './health'

export type DoseRow = {
  med: Medicine
  time: string
  date: string
  status: 'taken' | 'missed' | 'snoozed' | 'due' | 'upcoming'
}

export function formatTime(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setHours(h, m)
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
}

/** Doses scheduled for a date, with status derived from logs and the current time. */
export function dosesFor(data: UserData, date: string, now = new Date()): DoseRow[] {
  const isToday = date === localKey(now)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  return data.medicines
    .filter((m) => m.startDate <= date && (!m.endDate || m.endDate >= date))
    .flatMap((med) =>
      med.times.map((time) => {
        const logged = data.doseLogs[`${med.id}|${date}|${time}`]
        const [h, mm] = time.split(':').map(Number)
        const passed = !isToday || h * 60 + mm < nowMin - 60
        const status: DoseRow['status'] = logged ?? (isToday ? (passed ? 'due' : 'upcoming') : 'missed')
        return { med, time, date, status }
      }),
    )
    .sort((a, b) => a.time.localeCompare(b.time))
}

function localKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
