package com.fudan.reservation.mapper.violation;
import org.apache.ibatis.annotations.*;
import java.time.Instant;
import java.util.List;
@Mapper
public interface ViolationMapper {
    @Insert("INSERT INTO violation_record(reservation_id,student_id,occurred_at) VALUES(#{reservation},#{student},#{at})")
    int insert(@Param("reservation") long reservation,@Param("student") long student,@Param("at") Instant at);
    @Select("SELECT id FROM violation_record WHERE reservation_id=#{id}") long violationId(long id);
    @Select("SELECT id FROM violation_record WHERE student_id=#{student} AND revoked_at IS NULL AND occurred_at > #{after} AND occurred_at <= #{at} ORDER BY occurred_at,id")
    List<Long> basis(@Param("student") long student,@Param("after") Instant after,@Param("at") Instant at);
    @Insert("INSERT INTO reservation_suspension(student_id,trigger_violation_id,triggered_at,suspended_until) VALUES(#{student},#{violation},#{at},#{until})")
    int suspend(@Param("student") long student,@Param("violation") long violation,@Param("at") Instant at,@Param("until") Instant until);
    @Select("SELECT id FROM reservation_suspension WHERE trigger_violation_id=#{id}") long suspensionId(long id);
    @Insert("<script>INSERT INTO suspension_basis(reservation_suspension_id,violation_id) VALUES <foreach collection='ids' item='id' separator=','>(#{suspension},#{id})</foreach></script>")
    int saveBasis(@Param("suspension") long suspension,@Param("ids") List<Long> ids);
    @Select("SELECT CAST(id AS CHAR) id,suspended_until FROM reservation_suspension WHERE student_id=#{student} AND is_valid=1 AND suspended_until > #{now} ORDER BY suspended_until DESC,id DESC")
    List<ActiveSuspension> active(@Param("student") long student,@Param("now") Instant now);
    class ActiveSuspension {
        private String id;
        private Instant suspendedUntil;
        public String getId() {return id;}
        public void setId(String id) {this.id=id;}
        public Instant getSuspendedUntil() {return suspendedUntil;}
        public void setSuspendedUntil(Instant at) {this.suspendedUntil=at;}
    }
}
