package com.fudan.reservation.vo.statistics;

public class StatisticsRange {
    private String period;
    private String studyRoomId;
    private java.time.LocalDate startDate;
    private java.time.LocalDate endDate;
    public String getPeriod() { return period; }
    public void setPeriod(String value) { period = value; }
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { studyRoomId = value; }
    public java.time.LocalDate getStartDate() { return startDate; }
    public void setStartDate(java.time.LocalDate value) { startDate = value; }
    public java.time.LocalDate getEndDate() { return endDate; }
    public void setEndDate(java.time.LocalDate value) { endDate = value; }
    public void copyRange(StatisticsRange value) {
        period=value.period; studyRoomId=value.studyRoomId; startDate=value.startDate; endDate=value.endDate;
    }
}
