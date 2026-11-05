package com.fudan.reservation.mapper.account;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.vo.account.IdentityView;
import org.apache.ibatis.annotations.*;

@Mapper
public interface AccountMapper extends BaseMapper<LoginAccount> {
    @Select("SELECT * FROM login_account WHERE account_type=#{type} AND login_name=#{name}")
    LoginAccount find(@Param("type") String type, @Param("name") String name);

    @Select("SELECT * FROM login_account WHERE id=#{id} FOR UPDATE")
    LoginAccount lock(long id);

    @Select("SELECT CAST(a.id AS CHAR) account_id,a.account_type,a.login_name,a.email,a.must_change_password,"
            + "CAST(s.id AS CHAR) student_id,s.name,CAST(s.department_id AS CHAR) department_id,"
            + "d.name department_name,s.qualification_status FROM login_account a "
            + "LEFT JOIN student_profile s ON s.account_id=a.id LEFT JOIN department d ON d.id=s.department_id WHERE a.id=#{id}")
    IdentityView identity(long id);

    @Update("UPDATE login_account SET password_hash=#{hash},must_change_password=0,credential_version=credential_version+1 WHERE id=#{id} AND credential_version=#{version}")
    int changePassword(@Param("id") long id, @Param("hash") String hash, @Param("version") long version);
}
