package com.fudan.reservation.dto.reservation;

public class IntervalQuery {
    private String usageDate;
    private String startAt;
    private String endAt;
    private String hasPower;
    public String getUsageDate() { return usageDate; }
    public void setUsageDate(String value) { this.usageDate = value; }
    public String getStartAt() { return startAt; }
    public void setStartAt(String value) { this.startAt = value; }
    public String getEndAt() { return endAt; }
    public void setEndAt(String value) { this.endAt = value; }
    public String getHasPower() { return hasPower; }
    public void setHasPower(String value) { this.hasPower = value; }
}
