package com.fudan.reservation.mapper.account;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.vo.account.IdentityView;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface AccountMapper extends BaseMapper<LoginAccount> {
    @Select("<script>SELECT id,login_name FROM login_account WHERE account_type='STUDENT' AND login_name IN "
            + "<foreach collection='names' item='name' open='(' separator=',' close=')'>#{name}</foreach></script>")
    List<LoginAccount> studentNames(@Param("names") List<String> names);
    @Insert("<script>INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES "
            + "<foreach collection='rows' item='row' separator=','>('STUDENT',#{row.loginName},#{row.email},#{row.passwordHash},1)</foreach></script>")
    int insertStudents(@Param("rows") List<LoginAccount> rows);
    @Update("UPDATE login_account SET password_hash=#{hash},must_change_password=1,credential_version=credential_version+1 WHERE id=#{id} AND account_type='STUDENT' AND credential_version=#{version}")
    int resetStudentPassword(@Param("id") long id,@Param("hash") String hash,@Param("version") long version);
    @Select("SELECT * FROM login_account WHERE account_type=#{type} AND login_name=#{name}")
    LoginAccount find(@Param("type") String type, @Param("name") String name);

    @Select("SELECT * FROM login_account WHERE id=#{id} FOR UPDATE")
    LoginAccount lock(long id);

    @Select("SELECT CAST(a.id AS CHAR) account_id,a.account_type,a.login_name,a.email,a.must_change_password,"
            + "CAST(s.id AS CHAR) student_id,s.name,CAST(s.department_id AS CHAR) department_id,"
            + "d.name department_name,s.qualification_status FROM login_account a "
            + "LEFT JOIN student_profile s ON s.account_id=a.id LEFT JOIN department d ON d.id=s.department_id WHERE a.id=#{id}")
    IdentityView identity(long id);

    @Update("UPDATE login_account SET credential_version=credential_version+1 WHERE id=#{id}") int invalidate(long id);
    @Update("UPDATE login_account SET password_hash=#{hash},must_change_password=0,credential_version=credential_version+1 WHERE id=#{id} AND credential_version=#{version}")
    int changePassword(@Param("id") long id, @Param("hash") String hash, @Param("version") long version);
}
