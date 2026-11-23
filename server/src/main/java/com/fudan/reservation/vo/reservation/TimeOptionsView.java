package com.fudan.reservation.vo.reservation;

public class TimeOptionsView {
    private int maxSingleHours;
    public int getMaxSingleHours() { return maxSingleHours; }
    public void setMaxSingleHours(int value) { maxSingleHours = value; }
    private String studyRoomId;
    private String seatId;
    private java.time.LocalDate usageDate;
    private java.util.List<Integer> startHours;
    private java.util.List<Integer> endHours;
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { this.studyRoomId = value; }
    public String getSeatId() { return seatId; }
    public void setSeatId(String value) { this.seatId = value; }
    public java.time.LocalDate getUsageDate() { return usageDate; }
    public void setUsageDate(java.time.LocalDate value) { this.usageDate = value; }
    public java.util.List<Integer> getStartHours() { return startHours; }
    public void setStartHours(java.util.List<Integer> value) { this.startHours = value; }
    public java.util.List<Integer> getEndHours() { return endHours; }
    public void setEndHours(java.util.List<Integer> value) { this.endHours = value; }
}
