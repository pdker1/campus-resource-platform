package com.fudan.reservation.util;

import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import java.time.Instant;
import java.util.Collections;

public final class ReservationDuration {
    private ReservationDuration() {}
    public static boolean allows(Instant start, Instant end, int maxHours) {
        return end.isAfter(start) && !end.isAfter(start.plusSeconds(maxHours * 3600L));
    }
    public static void require(Instant start, Instant end, int maxHours) {
        if (!allows(start, end, maxHours)) {
            throw new BusinessException(ErrorCode.RESERVATION_DURATION_EXCEEDED,
                    "单笔预约最多 " + maxHours + " 小时，请重新选择结束时间", Collections.singletonMap("maxSingleHours", maxHours));
        }
    }
}
