package com.fudan.reservation.service.statistics;

import com.fudan.reservation.dto.statistics.StatisticsQuery;
import com.fudan.reservation.vo.statistics.*;

public interface StatisticsService {
    StatisticsSummary summary(StatisticsQuery query);
    HourlyOccupancy hourly(StatisticsQuery query);
}
