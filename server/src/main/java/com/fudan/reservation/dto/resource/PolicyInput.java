package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

public class PolicyInput {
    @JsonSetter(nulls = Nulls.FAIL) @Min(0) @Max(23)
    private Integer openHour;
    @JsonSetter(nulls = Nulls.FAIL) @Min(1) @Max(24)
    private Integer closeHour;
    public Integer getOpenHour() { return openHour; }
    public void setOpenHour(Integer value) { this.openHour = value; }
    public Integer getCloseHour() { return closeHour; }
    public void setCloseHour(Integer value) { this.closeHour = value; }
}
