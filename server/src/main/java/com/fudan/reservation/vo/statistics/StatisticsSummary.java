package com.fudan.reservation.vo.statistics;

public class StatisticsSummary extends StatisticsRange {
    private long reservationCount;
    private long signedCount;
    private long validViolationCount;
    private long cancelledCount;
    private java.util.List<CancellationCount> cancellationsByReason;
    private java.math.BigDecimal occupiedSeatHours;
    public long getReservationCount() { return reservationCount; }
    public void setReservationCount(long value) { reservationCount = value; }
    public long getSignedCount() { return signedCount; }
    public void setSignedCount(long value) { signedCount = value; }
    public long getValidViolationCount() { return validViolationCount; }
    public void setValidViolationCount(long value) { validViolationCount = value; }
    public long getCancelledCount() { return cancelledCount; }
    public void setCancelledCount(long value) { cancelledCount = value; }
    public java.util.List<CancellationCount> getCancellationsByReason() { return cancellationsByReason; }
    public void setCancellationsByReason(java.util.List<CancellationCount> value) { cancellationsByReason = value; }
    public java.math.BigDecimal getOccupiedSeatHours() { return occupiedSeatHours; }
    public void setOccupiedSeatHours(java.math.BigDecimal value) { occupiedSeatHours = value; }
}
