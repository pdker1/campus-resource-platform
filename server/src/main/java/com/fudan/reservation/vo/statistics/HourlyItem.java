package com.fudan.reservation.vo.statistics;

public class HourlyItem {
    private int hour;
    private java.math.BigDecimal occupiedSeatHours;
    public int getHour() { return hour; }
    public void setHour(int value) { hour = value; }
    public java.math.BigDecimal getOccupiedSeatHours() { return occupiedSeatHours; }
    public void setOccupiedSeatHours(java.math.BigDecimal value) { occupiedSeatHours = value; }
}
