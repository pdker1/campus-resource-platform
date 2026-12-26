package com.fudan.reservation.dto.reservation;

public class ReservationQuery extends com.fudan.reservation.dto.common.PageQuery {
    private String scope;
    private String usageDate;
    private String keyword;
    private String studyRoomId;
    private String seatId;
    private String studentId;
    private String status;
    public String getScope() { return scope; }
    public void setScope(String value) { this.scope = value; }
    public String getUsageDate() { return usageDate; }
    public void setUsageDate(String value) { this.usageDate = value; }
    public String getKeyword() { return keyword; }
    public void setKeyword(String value) { this.keyword = value; }
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { this.studyRoomId = value; }
    public String getSeatId() { return seatId; }
    public void setSeatId(String value) { this.seatId = value; }
    public String getStudentId() { return studentId; }
    public void setStudentId(String value) { this.studentId = value; }
    public String getStatus() { return status; }
    public void setStatus(String value) { this.status = value; }
}
