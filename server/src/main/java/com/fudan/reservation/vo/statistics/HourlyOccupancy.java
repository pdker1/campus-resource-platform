package com.fudan.reservation.vo.statistics;

public class HourlyOccupancy extends StatisticsRange {
    private java.util.List<HourlyItem> items;
    public java.util.List<HourlyItem> getItems() { return items; }
    public void setItems(java.util.List<HourlyItem> value) { items = value; }
}
