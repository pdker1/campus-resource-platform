package com.fudan.reservation.service.notification;
import java.time.Instant;
import com.fudan.reservation.entity.reservation.Reservation;
public interface BookingNotificationService {
    boolean exists(long reservation,String template);
    void send(Reservation reservation,String template,Instant occurredAt);
}
