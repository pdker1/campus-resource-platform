package com.fudan.reservation.vo.violation;
public class ViolationView {
    private String id;
    private String reservationId;
    private String studentId;
    private java.time.Instant occurredAt;
    private java.time.Instant revokedAt;
    private String revokedByAccountId;
    private String revocationReason;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    private String roomName;
    private String seatCode;
    private java.time.LocalDate usageDate;
    public String getId() {return id;}
    public void setId(String value) {this.id=value;}
    public String getReservationId() {return reservationId;}
    public void setReservationId(String value) {this.reservationId=value;}
    public String getStudentId() {return studentId;}
    public void setStudentId(String value) {this.studentId=value;}
    public java.time.Instant getOccurredAt() {return occurredAt;}
    public void setOccurredAt(java.time.Instant value) {this.occurredAt=value;}
    public java.time.Instant getRevokedAt() {return revokedAt;}
    public void setRevokedAt(java.time.Instant value) {this.revokedAt=value;}
    public String getRevokedByAccountId() {return revokedByAccountId;}
    public void setRevokedByAccountId(String value) {this.revokedByAccountId=value;}
    public String getRevocationReason() {return revocationReason;}
    public void setRevocationReason(String value) {this.revocationReason=value;}
    public java.time.Instant getCreatedAt() {return createdAt;}
    public void setCreatedAt(java.time.Instant value) {this.createdAt=value;}
    public java.time.Instant getUpdatedAt() {return updatedAt;}
    public void setUpdatedAt(java.time.Instant value) {this.updatedAt=value;}
    public String getRoomName() {return roomName;}
    public void setRoomName(String value) {this.roomName=value;}
    public String getSeatCode() {return seatCode;}
    public void setSeatCode(String value) {this.seatCode=value;}
    public java.time.LocalDate getUsageDate() {return usageDate;}
    public void setUsageDate(java.time.LocalDate value) {this.usageDate=value;}
}
