package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.WebAccountService;
import app.library.util.ResMap;
import lombok.Data;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import javax.validation.constraints.*;

@RestController
@RequestMapping("auth")
public class WebAuthController {
    @Resource private WebAccountService accounts;
    @Resource private JdbcTemplate jdbc;
    @Data public static class Login {
        @Pattern(regexp="[A-Za-z0-9_]{3,30}", message="账号须为3至30位字母、数字或下划线") @NotNull private String username;
        @NotBlank @Size(max=72) private String password;
    }
    @Data public static class Registration {
        @Pattern(regexp="[A-Za-z0-9_]{3,30}", message="账号须为3至30位字母、数字或下划线") @NotNull private String username;
        @Size(min=8, max=72, message="密码须为8至72位") @NotBlank private String password;
        @Size(max=30) @NotBlank(message="请填写姓名") private String name;
        @NotBlank(message="请选择学校") private String schoolId;
        @Size(max=60,message="所属系最多60字") private String department;
    }
    @Data public static class PasswordChange {
        @NotBlank private String oldPassword;
        @NotBlank @Size(min=8, max=72, message="密码须为8至72位") private String newPassword;
    }
    @PostMapping("login")
    public Object login(@Valid @RequestBody Login input) throws MyException { return accounts.login(input.username, input.password); }
    @PostMapping("register")
    public Object register(@Valid @RequestBody Registration input) throws MyException {
        return accounts.register(input.username, input.password, input.name, input.schoolId, input.department);
    }
    @GetMapping("schools")
    public Object schools() { return ResMap.ok(jdbc.queryForList("SELECT school_id AS schoolId, name FROM school ORDER BY name")); }
    @GetMapping("me")
    public Object me(HttpServletRequest request) throws MyException { return ResMap.ok(accounts.me((String) request.getAttribute("userId"))); }
    @PostMapping("logout")
    public Object logout(HttpServletRequest request) { accounts.logout((String) request.getAttribute("userId")); return ResMap.ok(); }
    @PostMapping("password")
    public Object password(@Valid @RequestBody PasswordChange input, HttpServletRequest request) throws MyException {
        accounts.changePassword((String) request.getAttribute("userId"), input.oldPassword, input.newPassword);
        return ResMap.ok();
    }
}
