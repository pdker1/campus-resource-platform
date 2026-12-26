package com.fudan.workflow;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;

public class RepairOrder {
    public String id;
    public String roomId;
    public String title;
    public String description;
    public String createdBy;
    public String createdByName;
    public String status;
    public String syncStatus = "CONFIRMED";
    public String pendingTarget;
    public String lastSyncError;
    public String m1State;
    public Boolean maintenanceBlocked;
    public String effectiveResourceStatus;
    public Instant lastSyncedAt;
    public Instant createdAt;
    public Instant updatedAt;
    public String flowVersion = "LEGACY";
    public String assigneeAccountId;
    public String assigneeName;
    public String assignedByAccountId;
    public String assignedByName;
    public Instant assignedAt;
    public Instant deadlineAt;
    public Instant startedAt;
    public Instant completedAt;
    public Instant acceptedAt;
    public Instant escalatedAt;
    public Instant escalationRecordedAt;
    public Integer rating;
    public String evaluationComment;
    public Instant evaluatedAt;
    public java.util.List<String> allowedActions = java.util.Collections.emptyList();
    public java.util.List<RepairEvent> events;
    @JsonIgnore public String idempotencyKey;
    @JsonIgnore public String requestHash;
    @JsonIgnore public long assignmentVersion;

    public String getSyncStatus() {
        return syncStatus;
    }
}
