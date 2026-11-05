package com.fudan.reservation.service.statistics.impl;

import com.fudan.reservation.dto.statistics.StatisticsQuery;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.resource.RoomMapper;
import com.fudan.reservation.mapper.statistics.StatisticsMapper;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.service.statistics.StatisticsService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.statistics.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.math.*;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.stream.Collectors;

@Service
@Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
public class StatisticsServiceImpl implements StatisticsService {
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private final StatisticsMapper mapper;
    private final RoomMapper rooms;
    private final AccountSessionManager sessions;
    private final Clock clock;
    public StatisticsServiceImpl(StatisticsMapper mapper, RoomMapper rooms, AccountSessionManager sessions, Clock clock) {
        this.mapper=mapper; this.rooms=rooms; this.sessions=sessions; this.clock=clock;
    }
    private StatisticsRange range(StatisticsQuery query, Instant now) {
        if (!"ADMIN".equals(sessions.currentAccount().getAccountType())) throw new BusinessException(ErrorCode.FORBIDDEN);
        String period=query.getPeriod()==null?"TODAY":query.getPeriod();
        if (!Arrays.asList("TODAY","WEEK","MONTH").contains(period)) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        Long room=Identifiers.optional(query.getStudyRoomId());
        // 注销资源仍保留历史，不能因当前资源状态而丢失统计。
        if (room!=null && rooms.selectById(room)==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        LocalDate today=now.atZone(BEIJING).toLocalDate(),start=today,end=today;
        if ("WEEK".equals(period)) { start=today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)); end=start.plusDays(6); }
        if ("MONTH".equals(period)) { start=today.withDayOfMonth(1); end=today.with(TemporalAdjusters.lastDayOfMonth()); }
        StatisticsRange range=new StatisticsRange();
        range.setPeriod(period); range.setStudyRoomId(room==null?null:room.toString()); range.setStartDate(start); range.setEndDate(end);
        return range;
    }
    private List<HourlyItem> hours(StatisticsRange range, Instant now) {
        return mapper.hourly(range.getStartDate(),range.getEndDate(),Identifiers.optional(range.getStudyRoomId()),now)
            .stream().map(row->{
                HourlyItem item=new HourlyItem(); item.setHour(row.getHour());
                item.setOccupiedSeatHours(BigDecimal.valueOf(row.getOccupiedMicros()).divide(BigDecimal.valueOf(3600000000L),12,RoundingMode.HALF_UP).stripTrailingZeros());
                return item;
            }).collect(Collectors.toList());
    }
    public StatisticsSummary summary(StatisticsQuery query) {
        Instant now=clock.instant(); StatisticsRange range=range(query,now); Long room=Identifiers.optional(range.getStudyRoomId());
        StatisticsSummary result=mapper.counts(range.getStartDate(),range.getEndDate(),room);
        result.copyRange(range);
        result.setValidViolationCount(mapper.validViolations(range.getStartDate(),range.getEndDate(),room));
        Map<String,Long> counts=new HashMap<>();
        for(CancellationCount row:mapper.cancellations(range.getStartDate(),range.getEndDate(),room)) counts.put(row.getCancelReason(),row.getCount());
        List<CancellationCount> cancellations=new ArrayList<>();
        for(String reason:Arrays.asList("STUDENT","NO_SHOW","RESOURCE_DISABLED","QUALIFICATION_DISABLED")) {
            CancellationCount row=new CancellationCount(); row.setCancelReason(reason); row.setCount(counts.getOrDefault(reason,0L)); cancellations.add(row);
        }
        result.setCancellationsByReason(cancellations);
        result.setOccupiedSeatHours(hours(range,now).stream().map(HourlyItem::getOccupiedSeatHours).reduce(BigDecimal.ZERO,BigDecimal::add));
        return result;
    }
    public HourlyOccupancy hourly(StatisticsQuery query) {
        Instant now=clock.instant(); StatisticsRange range=range(query,now);
        HourlyOccupancy result=new HourlyOccupancy(); result.copyRange(range); result.setItems(hours(range,now)); return result;
    }
}
