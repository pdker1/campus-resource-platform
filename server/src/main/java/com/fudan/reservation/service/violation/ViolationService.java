package com.fudan.reservation.service.violation;
import java.time.Instant;
import com.fudan.reservation.vo.violation.RestrictionView;
public interface ViolationService {
    void recordNoShow(long reservation, long student, Instant occurredAt);
    RestrictionView restriction(long student, Instant now);
}
