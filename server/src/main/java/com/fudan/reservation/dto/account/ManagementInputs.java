package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import java.util.*;

public final class ManagementInputs {
    private ManagementInputs() {}
    public static class RoleInput {
        @NotBlank @Size(max=50) public String name;
        @NotNull @Pattern(regexp="ALL_ROOMS|ASSIGNED_ROOMS") public String scopeType;
        @NotNull @Size(max=30) public List<@NotNull String> permissions;
        @Pattern(regexp="[0-9]+") public String expectedVersion;
    }
    public static class GrantInput {
        @NotNull @Size(max=20) public List<@Pattern(regexp="[1-9][0-9]{0,18}") String> roleIds;
        @NotNull @Size(max=500) public List<@Pattern(regexp="[1-9][0-9]{0,18}") String> roomIds;
        @Pattern(regexp="[a-f0-9]{64}") public String expectedVersion;
    }
    public static class AccountInput extends GrantInput {
        @NotBlank @Size(max=32) @Pattern(regexp="[A-Za-z0-9_.-]+") public String loginName;
        @NotBlank @Size(max=254) @Email public String email;
        @NotNull @Size(min=8,max=64) public String initialPassword;
    }
}
