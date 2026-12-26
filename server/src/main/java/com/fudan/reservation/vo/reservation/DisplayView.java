package com.fudan.reservation.vo.reservation;

public class DisplayView {
    private String studyRoomId;
    private String name;
    private java.time.Instant serverTime;
    private java.time.LocalDate date;
    private String code;
    private String message;
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { this.studyRoomId = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public java.time.Instant getServerTime() { return serverTime; }
    public void setServerTime(java.time.Instant value) { this.serverTime = value; }
    public java.time.LocalDate getDate() { return date; }
    public void setDate(java.time.LocalDate value) { this.date = value; }
    public String getCode() { return code; }
    public void setCode(String value) { this.code = value; }
    public String getMessage() { return message; }
    public void setMessage(String value) { this.message = value; }
}
