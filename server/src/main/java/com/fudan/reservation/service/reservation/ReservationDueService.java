package com.fudan.reservation.service.reservation;
import java.time.Instant;
public interface ReservationDueService {
    void catchUp(Instant now);
    boolean hasDue(long student,Instant now);
    void catchUpFor(long student,Long seat,Instant now);
}
