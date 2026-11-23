package com.fudan.reservation.vo.resource;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;

public class ClassroomSourceView {
    public String applicationId,roomId,sourceModule,state,applicantAccountId,initialReviewerAccountId,finalReviewerAccountId;
    public Instant startAt,endAt,submittedAt,deadlineAt,effectiveAt,releasedAt;
    @JsonIgnore public String requestHash;
}
