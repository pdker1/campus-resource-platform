package com.fudan.reservation.dto.reservation;

public class TimeOptionsQuery {
    private String usageDate;
    private String seatId;
    private Integer startHour;
    private String hasPower;
    public String getUsageDate() { return usageDate; }
    public void setUsageDate(String value) { this.usageDate = value; }
    public String getSeatId() { return seatId; }
    public void setSeatId(String value) { this.seatId = value; }
    public Integer getStartHour() { return startHour; }
    public void setStartHour(Integer value) { this.startHour = value; }
    public String getHasPower() { return hasPower; }
    public void setHasPower(String value) { this.hasPower = value; }
}
