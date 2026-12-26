package com.fudan.workflow;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;

public class RepairAssignmentInput {
    @NotBlank @Pattern(regexp="[1-9][0-9]{0,18}")
    @JsonDeserialize(using=RepairString.class)
    public String assigneeAccountId;
}
