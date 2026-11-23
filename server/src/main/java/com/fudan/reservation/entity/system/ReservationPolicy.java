package com.fudan.reservation.entity.system;

import java.time.Instant;

public class ReservationPolicy {
    private Long id;
    private Integer maxSingleHours;
    private Long version;
    private Instant updatedAt;
    public Long getId() { return id; }
    public void setId(Long value) { id = value; }
    public Integer getMaxSingleHours() { return maxSingleHours; }
    public void setMaxSingleHours(Integer value) { maxSingleHours = value; }
    public Long getVersion() { return version; }
    public void setVersion(Long value) { version = value; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant value) { updatedAt = value; }
}
