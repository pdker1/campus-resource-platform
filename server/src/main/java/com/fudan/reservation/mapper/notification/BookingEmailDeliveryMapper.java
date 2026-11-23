package com.fudan.reservation.mapper.notification;

import com.fudan.reservation.dto.notification.BookingEmailJob;
import org.apache.ibatis.annotations.*;
import java.time.Instant;

@Mapper
public interface BookingEmailDeliveryMapper {
    @Insert("INSERT INTO booking_email_delivery(mock_email_id,attempt_limit,next_attempt_at) "
            + "SELECT m.id,#{limit},#{now} FROM mock_email m WHERE m.reservation_id=#{reservation} AND m.template_code=#{template} "
            + "AND m.template_code IN ('BEFORE_REMINDER','UNSIGNED_REMINDER','NO_SHOW_CANCELLED','RESOURCE_CANCELLED','QUALIFICATION_CANCELLED') "
            + "AND NOT EXISTS(SELECT 1 FROM booking_email_delivery d WHERE d.mock_email_id=m.id)")
    int enqueue(@Param("reservation") long reservation, @Param("template") String template,
                @Param("limit") int limit, @Param("now") Instant now);

    @Select("SELECT id FROM booking_email_delivery WHERE status IN ('PENDING','RETRY') AND next_attempt_at<=#{now} "
            + "ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED")
    Long nextDue(Instant now);

    @Select("SELECT d.id,d.mock_email_id,d.status,d.attempt_count,d.attempt_limit,d.next_attempt_at,d.lease_token,d.lease_until,d.accepted_at,d.last_error_code,"
            + "m.template_code,m.recipient_email,m.subject,m.body,r.status reservation_status,r.start_at reservation_start_at "
            + "FROM booking_email_delivery d LEFT JOIN mock_email m ON m.id=d.mock_email_id "
            + "LEFT JOIN reservation r ON r.id=m.reservation_id WHERE d.id=#{id}")
    BookingEmailJob find(long id);

    @Select("SELECT id FROM booking_email_delivery WHERE id=#{id} FOR UPDATE")
    Long lock(long id);

    @Select("SELECT id,mock_email_id,status,attempt_count,attempt_limit FROM booking_email_delivery WHERE mock_email_id=#{mailId} FOR UPDATE")
    BookingEmailJob lockByMail(long mailId);

    @Update("UPDATE booking_email_delivery SET status='SENDING',attempt_count=attempt_count+1,lease_token=#{token},lease_until=#{until},last_error_code=NULL "
            + "WHERE id=#{id} AND status IN ('PENDING','RETRY')")
    int claim(@Param("id") long id, @Param("token") String token, @Param("until") Instant until);

    @Update("UPDATE booking_email_delivery SET status='SUPPRESSED',last_error_code=#{code} WHERE id=#{id} AND status IN ('PENDING','RETRY')")
    int suppress(@Param("id") long id, @Param("code") String code);

    @Update("UPDATE booking_email_delivery SET status='UNCERTAIN',lease_token=NULL,lease_until=NULL,last_error_code='LEASE_EXPIRED' "
            + "WHERE status='SENDING' AND lease_until<#{now}")
    int expireLeases(Instant now);

    @Update("UPDATE booking_email_delivery SET status=#{status},next_attempt_at=#{next},accepted_at=#{accepted},last_error_code=#{error},lease_token=NULL,lease_until=NULL "
            + "WHERE id=#{id} AND status='SENDING' AND lease_token=#{token}")
    int finish(@Param("id") long id, @Param("token") String token, @Param("status") String status,
               @Param("next") Instant next, @Param("accepted") Instant accepted, @Param("error") String error);

    @Update("UPDATE booking_email_delivery SET status='PENDING',attempt_limit=attempt_count+#{budget},next_attempt_at=#{now},last_error_code=NULL "
            + "WHERE id=#{id} AND status=#{expected}")
    int retry(@Param("id") long id, @Param("budget") int budget, @Param("now") Instant now,@Param("expected") String expected);
}
