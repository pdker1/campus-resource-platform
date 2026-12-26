package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;

public class ClassroomApplicantInput {
    @NotNull public Boolean eligible;
    @NotNull @Pattern(regexp="0|[1-9][0-9]{0,18}") public String expectedVersion;
}
