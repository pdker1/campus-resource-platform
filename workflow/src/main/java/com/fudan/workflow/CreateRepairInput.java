package com.fudan.workflow;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

public class CreateRepairInput {
    @NotBlank
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    @JsonDeserialize(using=RepairString.class)
    public String roomId;
    @NotBlank
    @JsonDeserialize(using=RepairString.class)
    public String title;
    @NotBlank
    @JsonDeserialize(using=RepairString.class)
    public String description;
}
