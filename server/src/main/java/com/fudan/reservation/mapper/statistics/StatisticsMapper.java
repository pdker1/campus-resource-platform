package com.fudan.reservation.mapper.statistics;

import com.fudan.reservation.vo.statistics.StatisticsSummary;
import org.apache.ibatis.annotations.*;
import java.time.*;
import java.util.List;

@Mapper
public interface StatisticsMapper {
    StatisticsSummary counts(@Param("start") LocalDate start, @Param("end") LocalDate end, @Param("room") Long room);
    long validViolations(@Param("start") LocalDate start, @Param("end") LocalDate end, @Param("room") Long room);
    List<com.fudan.reservation.vo.statistics.CancellationCount> cancellations(@Param("start") LocalDate start, @Param("end") LocalDate end, @Param("room") Long room);
    List<HourRow> hourly(@Param("start") LocalDate start, @Param("end") LocalDate end, @Param("room") Long room, @Param("now") Instant now);
    class HourRow {
        private int hour;
        private long occupiedMicros;
        public int getHour() { return hour; }
        public void setHour(int value) { hour = value; }
        public long getOccupiedMicros() { return occupiedMicros; }
        public void setOccupiedMicros(long value) { occupiedMicros = value; }
    }
}
