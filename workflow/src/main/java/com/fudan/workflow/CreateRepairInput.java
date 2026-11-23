package com.fudan.workflow;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;

public class CreateRepairInput {
    @NotBlank
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    public String roomId;
    @NotBlank
    public String title;
    @NotBlank
    public String description;
}
