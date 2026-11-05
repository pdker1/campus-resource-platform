package com.fudan.reservation.vo.statistics;

public class CancellationCount {
    private String cancelReason;
    private long count;
    public String getCancelReason() { return cancelReason; }
    public void setCancelReason(String value) { cancelReason = value; }
    public long getCount() { return count; }
    public void setCount(long value) { count = value; }
}
