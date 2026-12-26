package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;

public class ClassroomBookingInput {
    @NotNull @Pattern(regexp="ACTIVE|RELEASED") public String state;
    public Boolean onlyIfNeverActivated;
    @Min(1) public Integer attendeeCount;
    @Pattern(regexp="[1-9][0-9]{0,18}") public String applicantAccountId;
    @Pattern(regexp="[1-9][0-9]{0,18}") public String initialReviewerAccountId;
    @Pattern(regexp="[1-9][0-9]{0,18}") public String finalReviewerAccountId;
    @Size(max=40) public String startAt;
    @Size(max=40) public String endAt;
    @Size(max=40) public String submittedAt;
    @Size(max=40) public String deadlineAt;
}
