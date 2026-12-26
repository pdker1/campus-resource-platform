package com.fudan.workflow;

import java.time.Instant;

public class RepairEvent {
    public String id;
    public String eventType;
    public String actorAccountId;
    public String actorName;
    public String resultCode;
    public String comment;
    public Instant occurredAt;
    public Instant recordedAt;
}
