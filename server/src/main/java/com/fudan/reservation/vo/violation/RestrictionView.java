package com.fudan.reservation.vo.violation;

public class RestrictionView {
    private boolean isSuspended;
    private java.time.Instant suspendedUntil;
    private java.util.List<String> activeSuspensionIds;
    public boolean getIsSuspended() { return isSuspended; }
    public void setIsSuspended(boolean value) { this.isSuspended = value; }
    public java.time.Instant getSuspendedUntil() { return suspendedUntil; }
    public void setSuspendedUntil(java.time.Instant value) { this.suspendedUntil = value; }
    public java.util.List<String> getActiveSuspensionIds() { return activeSuspensionIds; }
    public void setActiveSuspensionIds(java.util.List<String> value) { this.activeSuspensionIds = value; }
}
