import { request } from './client'
import type { StatisticsQuery, StatisticsSummary, HourlyOccupancy } from '@/types/statistics'
export const statisticsSummary = (params: StatisticsQuery) => request<StatisticsSummary>({ url: '/admin/statistics/summary', params })
export const hourlyOccupancy = (params: StatisticsQuery) => request<HourlyOccupancy>({ url: '/admin/statistics/hourly-occupancy', params })
