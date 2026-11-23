package com.fudan.reservation.dto.resource;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Pattern;

public class MaintenanceStateInput {
    @NotNull
    @Pattern(regexp = "IN_REPAIR|ACCEPTED")
    private String state;

    public String getState() { return state; }
    public void setState(String value) { this.state = value; }
}
