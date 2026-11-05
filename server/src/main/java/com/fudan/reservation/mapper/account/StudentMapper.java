package com.fudan.reservation.mapper.account;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.account.StudentProfile;
import com.fudan.reservation.vo.account.StudentView;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface StudentMapper extends BaseMapper<StudentProfile> {
    String COLUMNS="CAST(s.id AS CHAR) id,CAST(s.account_id AS CHAR) account_id,a.login_name,s.name,"
            + "CAST(s.department_id AS CHAR) department_id,d.name department_name,a.email,s.qualification_status,"
            + "s.disabled_at,a.must_change_password,s.created_at,s.updated_at";
    String JOINS=" FROM student_profile s JOIN login_account a ON a.id=s.account_id AND a.account_type='STUDENT' JOIN department d ON d.id=s.department_id ";
    String FILTER="<where><if test='keyword != null'>(a.login_name LIKE #{keyword} COLLATE utf8mb4_0900_bin ESCAPE '!' OR s.name LIKE #{keyword} ESCAPE '!')</if>"
            + "<if test='department != null'>AND s.department_id=#{department}</if><if test='status != null'>AND s.qualification_status=#{status}</if></where>";
    @Select("<script>SELECT "+COLUMNS+JOINS+FILTER+" ORDER BY s.id LIMIT #{limit} OFFSET #{offset}</script>")
    List<StudentView> list(@Param("keyword") String keyword,@Param("department") Long department,@Param("status") String status,@Param("limit") int limit,@Param("offset") long offset);
    @Select("<script>SELECT COUNT(*) "+JOINS+FILTER+"</script>")
    long count(@Param("keyword") String keyword,@Param("department") Long department,@Param("status") String status);
    @Select("SELECT "+COLUMNS+JOINS+" WHERE s.id=#{id}") StudentView view(long id);
    @Select("SELECT * FROM student_profile WHERE id=#{id} FOR UPDATE") StudentProfile lock(long id);
    @Update("UPDATE student_profile SET qualification_status='DISABLED',disabled_at=#{at} WHERE id=#{id}") int disable(@Param("id") long id,@Param("at") java.time.Instant at);
    @Insert("<script>INSERT INTO student_profile(account_id,name,department_id,qualification_status) VALUES "
            + "<foreach collection='rows' item='row' separator=','>(#{row.accountId},#{row.name},#{row.departmentId},'ENABLED')</foreach></script>")
    int insertBatch(@Param("rows") List<StudentProfile> rows);
}
