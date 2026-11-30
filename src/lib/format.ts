export const fmtKg = (kg: number) =>
  kg >= 1000 ? `${(kg / 1000).toFixed(2)} t` : `${kg.toLocaleString('en-GB', { maximumFractionDigits: 0 })} kg`

export const fmtNum = (n: number, digits = 0) =>
  n.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const monthLabel = (ym: string, long = false) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'short',
    ...(long ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
