package com.fudan.reservation.util;

import com.fudan.reservation.exception.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

public final class ReservationTime {
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private ReservationTime() {}
    public static LocalDate date(String text) {
        try {
            if (text == null || !text.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new IllegalArgumentException();
            return LocalDate.parse(text);
        } catch (RuntimeException invalid) { throw new BusinessException(ErrorCode.INVALID_PARAMETER); }
    }
    public static Instant instant(String text) {
        try {
            if (text == null || !text.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,3})?Z")) throw new IllegalArgumentException();
            return Instant.parse(text);
        } catch (RuntimeException invalid) { throw new BusinessException(ErrorCode.INVALID_PARAMETER); }
    }
    public static Instant hour(LocalDate date, int hour) { return date.atStartOfDay(ZONE).plusHours(hour).toInstant(); }
    public static List<LocalDate> dates(Instant now) {
        ZonedDateTime local = now.atZone(ZONE);
        List<LocalDate> dates = new ArrayList<>();
        for (int i=0; i<(local.getHour()<8?2:3); i++) dates.add(local.toLocalDate().plusDays(i));
        return dates;
    }
    public static void interval(LocalDate date, Instant start, Instant end, Instant now) {
        if (!start.equals(start.truncatedTo(java.time.temporal.ChronoUnit.HOURS)) || !end.equals(end.truncatedTo(java.time.temporal.ChronoUnit.HOURS))
                || !end.isAfter(start) || start.isBefore(hour(date,0)) || !start.isBefore(hour(date,24)) || end.isAfter(hour(date,24)))
            throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        if (!dates(now).contains(date) || !start.isAfter(now)) throw new BusinessException(ErrorCode.INVALID_INTERVAL);
    }
    public static String canonical(Instant instant) { return new java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(instant); }
}
