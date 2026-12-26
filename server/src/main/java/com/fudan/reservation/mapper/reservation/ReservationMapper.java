package com.fudan.reservation.mapper.reservation;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.vo.reservation.*;
import com.fudan.reservation.dto.reservation.ReservationQuery;
import org.apache.ibatis.annotations.*;
import java.time.*;
import java.util.*;

@Mapper
public interface ReservationMapper extends BaseMapper<Reservation> {
    @Select("SELECT * FROM reservation WHERE student_id=#{student} AND request_key_hash=#{key}")
    Reservation byKey(@Param("student") long student, @Param("key") byte[] key);
    @Select("SELECT * FROM reservation WHERE id=#{id} FOR UPDATE") Reservation lock(long id);
    @Select("SELECT * FROM reservation WHERE student_id=#{student} AND status IN ('RESERVED','SIGNED') ORDER BY start_at,id FOR UPDATE")
    List<Reservation> lockActive(long student);
    @Select("SELECT * FROM reservation WHERE student_id=#{student} AND status IN ('RESERVED','SIGNED') ORDER BY start_at,id")
    List<Reservation> active(long student);
    @Select("<script>SELECT DISTINCT student_id FROM reservation WHERE status IN ('RESERVED','SIGNED') AND (student_id=#{student}<if test='seat != null'> OR seat_id=#{seat}</if>) ORDER BY student_id</script>")
    List<Long> relatedStudents(@Param("student") long student,@Param("seat") Long seat);
    @Select({
        "SELECT student_id FROM reservation WHERE status = 'RESERVED' AND start_at <= #{now}",
        "UNION SELECT student_id FROM reservation WHERE status = 'SIGNED' AND end_at <= #{now}",
        "UNION SELECT r.student_id FROM reservation r WHERE r.status IN ('RESERVED','SIGNED')",
        "AND r.start_at <= DATE_ADD(#{now}, INTERVAL 15 MINUTE)",
        "AND r.created_at <= DATE_SUB(r.start_at, INTERVAL 15 MINUTE)",
        "AND NOT EXISTS (SELECT 1 FROM mock_email m WHERE m.reservation_id = r.id AND m.template_code = 'BEFORE_REMINDER')",
        "ORDER BY student_id"
    })
    List<Long> dueCandidateStudents(@Param("now") Instant now);
    @Select("SELECT account_id FROM student_profile WHERE id=#{id}") Long accountId(long id);
    @Select("<script>SELECT * FROM reservation WHERE status IN ('RESERVED','SIGNED') <if test='room != null'>AND study_room_id=#{room}</if><if test='seat != null'>AND seat_id=#{seat}</if> ORDER BY student_id,id</script>")
    List<Reservation> affected(@Param("room") Long room,@Param("seat") Long seat);
    @Select("<script>SELECT DISTINCT s.* FROM student_profile s JOIN reservation r ON r.student_id=s.id WHERE r.status IN ('RESERVED','SIGNED') <if test='room != null'>AND r.study_room_id=#{room}</if><if test='seat != null'>AND r.seat_id=#{seat}</if> ORDER BY s.account_id</script>")
    List<com.fudan.reservation.entity.account.StudentProfile> affectedStudents(@Param("room") Long room,@Param("seat") Long seat);
    @Select("<script>SELECT * FROM reservation WHERE status IN ('RESERVED','SIGNED') <if test='room != null'>AND study_room_id=#{room}</if><if test='seat != null'>AND seat_id=#{seat}</if> ORDER BY id FOR UPDATE</script>")
    List<Reservation> lockAffected(@Param("room") Long room,@Param("seat") Long seat);
    @Select("SELECT a.id FROM login_account a JOIN student_profile s ON s.account_id=a.id WHERE s.id=#{student}") Long targetAccount(long student);
    @Select("SELECT COUNT(*) FROM reservation WHERE (student_id=#{student} OR seat_id=#{seat}) AND ((status='RESERVED' AND DATE_ADD(start_at,INTERVAL 15 MINUTE) <= #{now}) OR (status='SIGNED' AND end_at <= #{now}))") int overdue(@Param("student") long student,@Param("seat") long seat,@Param("now") Instant now);
    @Update("UPDATE reservation SET status='SIGNED',signed_at=#{at},sign_in_source=#{source} WHERE id=#{id}") int sign(@Param("id") long id,@Param("at") Instant at,@Param("source") String source);
    @Update("UPDATE reservation SET status='COMPLETED' WHERE id=#{id}") int complete(long id);
    @Update("UPDATE reservation SET status='CANCELLED',cancelled_at=#{cancelledAt},cancel_reason=#{cancelReason} WHERE id=#{id}") int cancel(Reservation reservation);
    @Delete("DELETE FROM reservation_slot WHERE reservation_id=#{id}") int release(long id);
    @Insert("<script>INSERT INTO reservation_slot(reservation_id,student_id,seat_id,slot_start_at) VALUES <foreach collection='hours' item='hour' separator=','>(#{reservation},#{student},#{seat},#{hour})</foreach></script>")
    int allocate(@Param("reservation") long reservation,@Param("student") long student,@Param("seat") long seat,@Param("hours") List<Instant> hours);
    @Select("SELECT COUNT(*) FROM reservation_slot WHERE student_id=#{student} AND slot_start_at >= #{start} AND slot_start_at < #{end}")
    int studentConflict(@Param("student") long student,@Param("start") Instant start,@Param("end") Instant end);
    @Select("SELECT COUNT(*) FROM reservation_slot WHERE seat_id=#{seat} AND slot_start_at >= #{start} AND slot_start_at < #{end}")
    int seatConflict(@Param("seat") long seat,@Param("start") Instant start,@Param("end") Instant end);
    @Select("SELECT DISTINCT r.id FROM reservation r JOIN reservation p ON p.student_id=r.student_id AND p.seat_id=r.seat_id AND p.end_at=r.start_at AND p.status IN ('SIGNED','COMPLETED') JOIN study_room room ON room.id=r.study_room_id JOIN seat s ON s.id=r.seat_id WHERE r.student_id=#{student} AND r.status='RESERVED' AND room.resource_status='ENABLED' AND s.resource_status='ENABLED' AND HOUR(DATE_ADD(r.start_at,INTERVAL 8 HOUR)) >= room.open_hour AND HOUR(DATE_ADD(r.start_at,INTERVAL 8 HOUR)) < room.close_hour")
    List<Long> autoEligible(long student);
    @Select("SELECT CONCAT(m.reservation_id,':',m.template_code) FROM mock_email m JOIN reservation r ON r.id=m.reservation_id WHERE r.student_id=#{student} AND r.status IN ('RESERVED','SIGNED')")
    List<String> sentNodes(long student);
    List<Reservation> occupied(@Param("rooms") List<Long> rooms,@Param("student") long student,@Param("start") Instant start,@Param("end") Instant end);
    List<SeatAvailability> seats(@Param("rooms") List<Long> rooms);
    ReservationView view(long id);
    AdminReservationView adminView(long id);
    List<AdminReservationView> list(@Param("q") ReservationQuery query,@Param("student") Long student,@Param("pattern") String pattern,@Param("exact") Long exact,@Param("offset") long offset,@Param("scopeRoomIds") List<Long> scopeRoomIds);
    long count(@Param("q") ReservationQuery query,@Param("student") Long student,@Param("pattern") String pattern,@Param("exact") Long exact,@Param("scopeRoomIds") List<Long> scopeRoomIds);
}
