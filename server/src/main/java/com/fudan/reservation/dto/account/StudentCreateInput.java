package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
public class StudentCreateInput {
    @NotBlank @CharacterLength(max=32)
    private String loginName;
    @NotBlank @CharacterLength(max=50)
    private String name;
    @NotNull @Pattern(regexp="[1-9][0-9]{0,18}")
    private String departmentId;
    @NotBlank @CharacterLength(max=254) @Pattern(regexp="[^\\s@]+@[^\\s@]+\\.[^\\s@]+", message="邮箱格式不正确")
    private String email;
    @NotEmpty @CharacterLength(min=8,max=64)
    private String initialPassword;
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getEmail() { return email; }
    public void setEmail(String value) { this.email = value; }
    public String getInitialPassword() { return initialPassword; }
    public void setInitialPassword(String value) { this.initialPassword = value; }
}
