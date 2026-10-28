package app.library.service;

import app.library.config.JwtConfig;
import app.library.dao.*;
import app.library.entity.user.*;
import app.library.exceptions.MyException;
import app.library.util.ResMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import javax.annotation.PostConstruct;
import javax.annotation.Resource;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.springframework.data.redis.core.StringRedisTemplate;

@Service
public class WebAccountService {
    @Resource private JdbcTemplate jdbc;
    @Resource private UserDao users;
    @Resource private UserInfoDao profiles;
    @Resource private UserRecordDao records;
    @Resource private UserSchoolDao memberships;
    @Resource private SchoolDao schools;
    @Resource private JwtConfig jwt;
    @Resource private StringRedisTemplate redis;
    @Resource private DepartmentCatalog departments;
    @Value("${web.admin-password:}") private String adminPassword;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();

    @PostConstruct
    public void initialize() {
        jdbc.execute("CREATE TABLE IF NOT EXISTS web_account (username VARCHAR(50) PRIMARY KEY, password_hash VARCHAR(100) NOT NULL, user_id VARCHAR(100) NOT NULL UNIQUE, department VARCHAR(60) NOT NULL DEFAULT '')");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='web_account' AND column_name='department'",Integer.class)==0) {
            jdbc.execute("ALTER TABLE web_account ADD COLUMN department VARCHAR(60) NOT NULL DEFAULT ''");
        }
        if (!adminPassword.isEmpty() && users.queryById("admin") != null
                && jdbc.queryForObject("SELECT COUNT(*) FROM web_account WHERE user_id='admin'", Integer.class) == 0) {
            jdbc.update("INSERT INTO web_account (username,password_hash,user_id) VALUES (?, ?, ?)", "admin", passwords.encode(adminPassword), "admin");
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> register(String username, String password, String name, String schoolId, String department) throws MyException {
        String selectedDepartment=departments.normalize(department,null);
        if (schools.queryById(schoolId) == null) throw new MyException("请选择有效的学校");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM web_account WHERE username=?", Integer.class, username) > 0)
            throw new MyException("该账号已存在");
        String id = UUID.randomUUID().toString();
        User user = new User();
        user.setUserId(id);
        users.insert(user);
        UserInfo profile = new UserInfo();
        profile.setUserId(id);
        profile.setNickName(name.trim());
        profile.setAvatarUrl("/avatar.svg");
        profiles.insert(profile);
        UserRecord record = new UserRecord();
        record.setUserId(id);
        record.setCredit(100);
        record.setAllTime(0);
        record.setMaxTime(0);
        record.setDayRank(0);
        record.setWeekRank(0);
        record.setMonthRank(0);
        record.setAllRank(0);
        records.insert(record);
        memberships.insert(new UserSchool(UUID.randomUUID().toString(), id, schoolId, false));
        jdbc.update("INSERT INTO web_account (username,password_hash,user_id,department) VALUES (?, ?, ?, ?)", username, passwords.encode(password), id, selectedDepartment==null?"":selectedDepartment);
        return ResMap.ok("注册成功，请登录");
    }

    public Map<String, Object> login(String username, String password) throws MyException {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM web_account WHERE username=?", username);
        if (rows.isEmpty() || !passwords.matches(password, (String) rows.get(0).get("password_hash")))
            throw new MyException("账号或密码错误");
        String id = (String) rows.get(0).get("user_id");
        String token = jwt.createToken(id);
        redis.opsForValue().set(id + ":token", token, 7, TimeUnit.DAYS);
        return ResMap.ok("token", token).put("account", me(id)).build();
    }

    public Map<String, Object> me(String id) throws MyException {
        UserSchool membership = memberships.queryByUserId(id);
        UserInfo profile = profiles.queryById(id);
        if (membership == null || profile == null) throw new MyException("账号资料不完整，请联系管理员");
        List<Map<String,Object>> names = jdbc.queryForList("SELECT username,department FROM web_account WHERE user_id=?", id);
        Map<String, Object> account = new LinkedHashMap<>();
        account.put("userId", id);
        account.put("username", names.isEmpty() ? id : names.get(0).get("username"));
        account.put("department", names.isEmpty() ? "" : names.get(0).get("department"));
        account.put("name", profile.getNickName());
        account.put("schoolId", membership.getSchoolId());
        account.put("role", Boolean.TRUE.equals(membership.getManagement()) ? "admin" : "student");
        return account;
    }

    public void logout(String id) { redis.delete(id + ":token"); }

    public void changePassword(String id, String oldPassword, String newPassword) throws MyException {
        List<String> hashes = jdbc.queryForList("SELECT password_hash FROM web_account WHERE user_id=?", String.class, id);
        if (hashes.isEmpty() || !passwords.matches(oldPassword, hashes.get(0))) throw new MyException("原密码错误");
        jdbc.update("UPDATE web_account SET password_hash=? WHERE user_id=?", passwords.encode(newPassword), id);
        logout(id);
    }
}
