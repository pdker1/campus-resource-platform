package com.fudan.reservation.mapper.notification;

import com.fudan.reservation.vo.notification.MailDetail;
import com.fudan.reservation.vo.notification.MailSummary;
import org.apache.ibatis.annotations.*;
import org.apache.ibatis.session.RowBounds;
import java.time.Instant;
import java.util.List;

@Mapper
public interface MockEmailMapper {
    @Insert("INSERT INTO mock_email(recipient_account_id,recipient_email,template_code,subject,body,event_key,occurred_at) "
            + "VALUES(#{id},#{email},'PASSWORD_RECOVERY','密码找回验证码',#{body},#{event},#{at})")
    int insertRecovery(@Param("id") long id, @Param("email") String email, @Param("body") String body,
                       @Param("event") byte[] event, @Param("at") Instant at);
    @Select("SELECT COUNT(*) FROM mock_email WHERE event_key=#{event}")
    int eventExists(byte[] event);

    @Insert("INSERT INTO mock_email(recipient_account_id,recipient_email,reservation_id,template_code,subject,body,event_key,occurred_at) VALUES(#{account},#{email},#{reservation},#{template},#{subject},#{body},#{event},#{at})")
    int insertBooking(@Param("account") long account,@Param("email") String email,@Param("reservation") long reservation,@Param("template") String template,@Param("subject") String subject,@Param("body") String body,@Param("event") byte[] event,@Param("at") Instant at);
    @Select("SELECT COUNT(*) FROM mock_email WHERE reservation_id=#{reservation} AND template_code=#{template}")
    int bookingExists(@Param("reservation") long reservation,@Param("template") String template);
    String FILTER = "<where><if test='accountId != null'>m.recipient_account_id=#{accountId}</if>"
            + "<if test='reservationId != null'>AND m.reservation_id=#{reservationId}</if>"
            + "<if test='template != null'>AND m.template_code=#{template}</if></where>";
    String COLUMNS = "CAST(m.id AS CHAR) id,CAST(m.recipient_account_id AS CHAR) recipient_account_id,m.recipient_email,"
            + "CAST(m.reservation_id AS CHAR) reservation_id,m.template_code,m.subject,m.occurred_at,m.created_at,"
            + "COALESCE(d.status,'MOCK_ONLY') delivery_status,d.attempt_count delivery_attempt_count,d.attempt_limit delivery_attempt_limit,"
            + "d.next_attempt_at delivery_next_attempt_at,d.accepted_at delivery_accepted_at,d.last_error_code delivery_last_error_code";
    String JOIN = " FROM mock_email m LEFT JOIN booking_email_delivery d ON d.mock_email_id=m.id ";
    @Select("<script>SELECT " + COLUMNS + JOIN + FILTER + " ORDER BY m.occurred_at DESC,m.id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<MailSummary> list(@Param("accountId") Long accountId, @Param("reservationId") Long reservationId,
                           @Param("template") String template, @Param("limit") int limit, @Param("offset") long offset);
    @Select("<script>SELECT COUNT(*) FROM mock_email m " + FILTER + "</script>")
    long count(@Param("accountId") Long accountId, @Param("reservationId") Long reservationId, @Param("template") String template);
    @Select("SELECT " + COLUMNS + ",m.body" + JOIN + "WHERE m.id=#{id}")
    MailDetail detail(long id);
}
