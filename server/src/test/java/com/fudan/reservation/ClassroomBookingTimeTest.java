package com.fudan.reservation;

import com.fudan.reservation.util.ClassroomBookingTime;
import com.fudan.reservation.exception.BusinessException;
import org.junit.jupiter.api.Test;
import java.time.*;
import static org.junit.jupiter.api.Assertions.*;

class ClassroomBookingTimeTest {
    @Test void m2UsesSevenBeijingDaysAndAllowsLongerThanFourHoursWithinTheDay() {
        Instant now=Instant.parse("2031-05-06T00:00:00Z");assertEquals(7,ClassroomBookingTime.dates(now).size());assertEquals(LocalDate.of(2031,5,12),ClassroomBookingTime.dates(now).get(6));
        ClassroomBookingTime.interval(Instant.parse("2031-05-06T01:00:00Z"),Instant.parse("2031-05-06T16:00:00Z"),now,0,24);
        assertThrows(BusinessException.class,()->ClassroomBookingTime.interval(Instant.parse("2031-05-13T01:00:00Z"),Instant.parse("2031-05-13T02:00:00Z"),now,0,24));
        assertThrows(BusinessException.class,()->ClassroomBookingTime.interval(now,now.plusSeconds(3600),now,0,24));
        assertThrows(BusinessException.class,()->ClassroomBookingTime.instant("2031-05-06T01:00:00.0000Z"));
        assertThrows(BusinessException.class,()->ClassroomBookingTime.instant("2031-05-06T09:00:00+08:00"));
    }
}
