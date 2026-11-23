package com.fudan.reservation.util;

import com.fudan.reservation.exception.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** M2 has its own confirmed date policy; the M1 single-reservation duration does not apply. */
public final class ClassroomBookingTime {
    public static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    private ClassroomBookingTime() {}
    public static List<LocalDate> dates(Instant now) {
        LocalDate today=now.atZone(ZONE).toLocalDate();List<LocalDate> values=new ArrayList<>();
        for(int i=0;i<7;i++)values.add(today.plusDays(i));return values;
    }
    public static Instant instant(String value) {
        return ReservationTime.instant(value);
    }
    public static Instant now(Clock clock) {return clock.instant().truncatedTo(ChronoUnit.MILLIS);}
    public static void interval(Instant start,Instant end,Instant now,int open,int close) {
        ZonedDateTime local=start.atZone(ZONE),finish=end.atZone(ZONE);
        boolean sameDay=end.isAfter(start) && !end.isAfter(local.toLocalDate().plusDays(1).atStartOfDay(ZONE).toInstant());
        if(!dates(now).contains(local.toLocalDate()) || !start.isAfter(now) || !sameDay
                || local.getMinute()!=0 || local.getSecond()!=0 || local.getNano()!=0 || finish.getMinute()!=0 || finish.getSecond()!=0 || finish.getNano()!=0
                || start.isBefore(local.toLocalDate().atStartOfDay(ZONE).plusHours(open).toInstant())
                || end.isAfter(local.toLocalDate().atStartOfDay(ZONE).plusHours(close).toInstant()))throw new BusinessException(ErrorCode.CLASSROOM_INTERVAL);
    }
}
