package com.fudan.reservation.vo.reservation;

public class CalendarView {
    private int maxSingleHours;
    public int getMaxSingleHours() { return maxSingleHours; }
    public void setMaxSingleHours(int value) { maxSingleHours = value; }
    private java.time.Instant serverTime;
    private java.util.List<java.time.LocalDate> availableDates;
    public java.time.Instant getServerTime() { return serverTime; }
    public void setServerTime(java.time.Instant value) { this.serverTime = value; }
    public java.util.List<java.time.LocalDate> getAvailableDates() { return availableDates; }
    public void setAvailableDates(java.util.List<java.time.LocalDate> value) { this.availableDates = value; }
}
