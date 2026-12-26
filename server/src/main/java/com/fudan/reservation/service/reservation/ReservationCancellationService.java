package com.fudan.reservation.service.reservation;
import com.fudan.reservation.entity.reservation.Reservation;
import java.time.Instant;
import java.util.List;
public interface ReservationCancellationService {
    void cancelAll(List<Reservation> reservations,String reason,Instant at);
}
