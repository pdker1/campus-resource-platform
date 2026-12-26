package com.fudan.workflow.classroom;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;
import java.util.List;

public class ClassroomApplication {
    public String id,roomId,roomName,purpose,applicantAccountId,applicantName;
    public Integer attendeeCount;
    public Instant startAt,endAt,submittedAt,deadlineAt,createdAt,updatedAt;
    public String status,syncStatus,pendingTarget,lastSyncError,resultCode;
    public String initialReviewerAccountId,initialComment,finalReviewerAccountId,finalComment;
    public Instant initialReviewedAt,finalReviewedAt,effectiveAt,releasedAt,lastSyncedAt;
    public List<ClassroomEvent> events;
    @JsonIgnore public String idempotencyKey;
    @JsonIgnore public String requestHash;
}
