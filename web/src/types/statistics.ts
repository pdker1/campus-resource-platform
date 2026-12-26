export type StatisticsPeriod = 'TODAY' | 'WEEK' | 'MONTH'
export interface StatisticsQuery { period: StatisticsPeriod; studyRoomId?: string }
export interface StatisticsRange { period: StatisticsPeriod; studyRoomId: string | null; startDate: string; endDate: string }
export interface HourlyItem { hour: number; occupiedSeatHours: number }
export interface StatisticsSummary extends StatisticsRange {
  reservationCount: number; signedCount: number; validViolationCount: number; cancelledCount: number
  cancellationsByReason: { cancelReason: string; count: number }[]
  occupiedSeatHours: number
}
export interface HourlyOccupancy extends StatisticsRange { items: HourlyItem[] }
