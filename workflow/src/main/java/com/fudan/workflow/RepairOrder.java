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
    @JsonIgnore public String idempotencyKey;
    @JsonIgnore public String requestHash;

    public String getSyncStatus() {
        return syncStatus;
    }
}
