package com.fudan.reservation.vo.system;

import com.fudan.reservation.entity.system.ReservationPolicy;
import java.time.Instant;

public class ReservationPolicyView {
    private final int maxSingleHours;
    private final String version;
    private final Instant updatedAt;
    public ReservationPolicyView(ReservationPolicy policy) {
        maxSingleHours = policy.getMaxSingleHours();
        version = policy.getVersion().toString();
        updatedAt = policy.getUpdatedAt();
    }
    public int getMaxSingleHours() { return maxSingleHours; }
    public String getVersion() { return version; }
    public Instant getUpdatedAt() { return updatedAt; }
}
