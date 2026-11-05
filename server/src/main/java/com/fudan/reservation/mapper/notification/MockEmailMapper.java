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
    String FILTER = "<where><if test='accountId != null'>recipient_account_id=#{accountId}</if>"
            + "<if test='reservationId != null'>AND reservation_id=#{reservationId}</if>"
            + "<if test='template != null'>AND template_code=#{template}</if></where>";
    String COLUMNS = "CAST(id AS CHAR) id,CAST(recipient_account_id AS CHAR) recipient_account_id,recipient_email,"
            + "CAST(reservation_id AS CHAR) reservation_id,template_code,subject,occurred_at,created_at";
    @Select("<script>SELECT " + COLUMNS + " FROM mock_email " + FILTER + " ORDER BY occurred_at DESC,id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<MailSummary> list(@Param("accountId") Long accountId, @Param("reservationId") Long reservationId,
                           @Param("template") String template, @Param("limit") int limit, @Param("offset") long offset);
    @Select("<script>SELECT COUNT(*) FROM mock_email " + FILTER + "</script>")
    long count(@Param("accountId") Long accountId, @Param("reservationId") Long reservationId, @Param("template") String template);
    @Select("SELECT " + COLUMNS + ",body FROM mock_email WHERE id=#{id}")
    MailDetail detail(long id);
}
