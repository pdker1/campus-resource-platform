import type { TimeOptions } from '../types/reservation'

export async function readTimeSelection(query: (startHour?: number) => Promise<TimeOptions>, previousStart: number | null, previousEnd: number | null) {
  const requested = previousStart !== null && Number.isInteger(previousStart) && previousStart >= 0 && previousStart < 24 ? previousStart : undefined
  let options = await query(requested)
  const start = requested !== undefined && options.startHours.includes(requested) ? requested : options.startHours[0] ?? null
  if (start !== null && start !== requested) options = await query(start)
  // A reservation can consume the fallback hour between these two reads.
  const validStart = start !== null && options.startHours.includes(start) && options.endHours.length > 0
  const endHours = validStart ? options.endHours : []
  const end = previousEnd !== null && endHours.includes(previousEnd) ? previousEnd : endHours[0] ?? null
  return { startHours: options.startHours, start: validStart ? start : null, endHours, end, maxSingleHours: options.maxSingleHours }
}
