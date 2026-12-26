package com.fudan.reservation.dto.reservation;

public class ReservationCreateInput {
    private String seatId;
    private String usageDate;
    private String startAt;
    private String endAt;
    public String getSeatId() { return seatId; }
    public void setSeatId(String value) { this.seatId = value; }
    public String getUsageDate() { return usageDate; }
    public void setUsageDate(String value) { this.usageDate = value; }
    public String getStartAt() { return startAt; }
    public void setStartAt(String value) { this.startAt = value; }
    public String getEndAt() { return endAt; }
    public void setEndAt(String value) { this.endAt = value; }
}
