package com.fudan.workflow.classroom;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

public class CreateClassroomInput {
    @NotBlank @Pattern(regexp="[1-9][0-9]{0,18}") @JsonDeserialize(using=ClassroomString.class) public String roomId;
    @NotBlank @JsonDeserialize(using=ClassroomString.class) public String startAt;
    @NotBlank @JsonDeserialize(using=ClassroomString.class) public String endAt;
    @JsonDeserialize(using=ClassroomString.class) public String purpose;
}
