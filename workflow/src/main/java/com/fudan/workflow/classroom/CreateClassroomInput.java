package com.fudan.workflow.classroom;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

public class CreateClassroomInput {
    @NotBlank @Pattern(regexp="[1-9][0-9]{0,18}") @JsonDeserialize(using=ClassroomString.class) public String roomId;
    @NotBlank @JsonDeserialize(using=ClassroomString.class) public String startAt;
    @NotBlank @JsonDeserialize(using=ClassroomString.class) public String endAt;
    @JsonDeserialize(using=ClassroomString.class) public String purpose;
    public int attendeeCount=1;

    @JsonSetter("attendeeCount")
    public void setAttendeeCount(JsonNode value) {
        if(value==null || !value.isIntegralNumber() || !value.canConvertToInt())
            throw new IllegalArgumentException("申请人数须为正整数");
        attendeeCount=value.intValue();
    }
}
