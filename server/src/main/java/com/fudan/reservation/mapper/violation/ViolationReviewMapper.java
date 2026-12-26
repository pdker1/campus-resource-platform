package com.fudan.reservation.mapper.violation;
import com.fudan.reservation.vo.violation.*;
import org.apache.ibatis.annotations.*;
import java.time.Instant;
import java.util.*;
@Mapper
public interface ViolationReviewMapper {
    String COLS="CAST(v.id AS CHAR) id,CAST(v.reservation_id AS CHAR) reservation_id,CAST(v.student_id AS CHAR) student_id,v.occurred_at,v.revoked_at,CAST(v.revoked_by_account_id AS CHAR) revoked_by_account_id,v.revocation_reason,v.created_at,v.updated_at,room.name room_name,s.seat_code,r.usage_date";
    String JOINS=" FROM violation_record v JOIN reservation r ON r.id=v.reservation_id JOIN study_room room ON room.id=r.study_room_id JOIN seat s ON s.id=r.seat_id JOIN student_profile st ON st.id=v.student_id JOIN login_account a ON a.id=st.account_id ";
    String FILTER="<where><if test='student != null'>v.student_id=#{student} </if><if test='revoked != null and revoked'> AND v.revoked_at IS NOT NULL </if><if test='revoked != null and !revoked'> AND v.revoked_at IS NULL </if></where>";
    @Select("<script>SELECT "+COLS+",a.login_name,st.name student_name"+JOINS+FILTER+" ORDER BY v.occurred_at DESC,v.id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<AdminViolationView> list(@Param("student") Long student,@Param("revoked") Boolean revoked,@Param("limit") int limit,@Param("offset") long offset);
    @Select("<script>SELECT COUNT(*) FROM violation_record v "+FILTER+"</script>") long count(@Param("student") Long student,@Param("revoked") Boolean revoked);
    @Select("SELECT "+COLS+JOINS+" WHERE v.id=#{id}") ViolationView view(long id);
    @Select("SELECT CAST(id AS CHAR) id,CAST(student_id AS CHAR) student_id,revoked_at FROM violation_record WHERE id=#{id} FOR UPDATE") ViolationView lock(long id);
    @Update("UPDATE violation_record SET revoked_at=#{at},revoked_by_account_id=#{operator},revocation_reason=#{reason} WHERE id=#{id}")
    int revoke(@Param("id") long id,@Param("operator") long operator,@Param("reason") String reason,@Param("at") Instant at);
    @Update("UPDATE reservation_suspension p JOIN suspension_basis b ON b.reservation_suspension_id=p.id SET p.is_valid=0,p.invalidated_at=#{at} WHERE b.violation_id=#{violation} AND p.is_valid=1 AND (SELECT COUNT(*) FROM violation_record v WHERE v.student_id=p.student_id AND v.revoked_at IS NULL AND v.occurred_at > DATE_SUB(p.triggered_at,INTERVAL 30 DAY) AND v.occurred_at <= p.triggered_at) < 3")
    int recalculate(@Param("violation") long violation,@Param("at") Instant at);
    @Select("SELECT CAST(id AS CHAR) id,CAST(student_id AS CHAR) student_id,CAST(trigger_violation_id AS CHAR) trigger_violation_id,triggered_at,suspended_until,is_valid,invalidated_at,created_at,updated_at FROM reservation_suspension WHERE student_id=#{student} ORDER BY triggered_at DESC,id DESC LIMIT #{limit} OFFSET #{offset}")
    List<SuspensionView> suspensions(@Param("student") long student,@Param("limit") int limit,@Param("offset") long offset);
    @Select("SELECT COUNT(*) FROM reservation_suspension WHERE student_id=#{student}") long suspensionCount(long student);
    @Select("<script>SELECT CAST(reservation_suspension_id AS CHAR) suspension_id,CAST(violation_id AS CHAR) violation_id FROM suspension_basis WHERE reservation_suspension_id IN <foreach collection='ids' item='id' open='(' separator=',' close=')'>#{id}</foreach> ORDER BY id</script>")
    List<BasisRow> bases(@Param("ids") List<String> ids);
    class BasisRow {
        private String suspensionId;private String violationId;
        public String getSuspensionId() {return suspensionId;} public void setSuspensionId(String value) {suspensionId=value;}
        public String getViolationId() {return violationId;} public void setViolationId(String value) {violationId=value;}
    }
}
