package com.fudan.reservation.dto.system;

import javax.validation.constraints.*;

public class ReservationPolicyInput {
    @NotNull @Min(1) @Max(24)
    private Integer maxSingleHours;
    @NotNull @Pattern(regexp="0|[1-9][0-9]{0,18}")
    private String expectedVersion;
    public Integer getMaxSingleHours() { return maxSingleHours; }
    public void setMaxSingleHours(Integer value) { maxSingleHours = value; }
    public String getExpectedVersion() { return expectedVersion; }
    public void setExpectedVersion(String value) { expectedVersion = value; }
}
