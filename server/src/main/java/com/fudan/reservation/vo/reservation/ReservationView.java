package com.fudan.reservation.vo.reservation;

public class ReservationView {
    private String id;
    private String studentId;
    private String studyRoomId;
    private String seatId;
    private java.time.LocalDate usageDate;
    private java.time.Instant startAt;
    private java.time.Instant endAt;
    private String status;
    private java.time.Instant signedAt;
    private String signInSource;
    private java.time.Instant cancelledAt;
    private String cancelReason;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    private String roomName;
    private String seatCode;
    private String locationDescription;
    public String getId() { return id; }
    public void setId(String value) { this.id = value; }
    public String getStudentId() { return studentId; }
    public void setStudentId(String value) { this.studentId = value; }
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { this.studyRoomId = value; }
    public String getSeatId() { return seatId; }
    public void setSeatId(String value) { this.seatId = value; }
    public java.time.LocalDate getUsageDate() { return usageDate; }
    public void setUsageDate(java.time.LocalDate value) { this.usageDate = value; }
    public java.time.Instant getStartAt() { return startAt; }
    public void setStartAt(java.time.Instant value) { this.startAt = value; }
    public java.time.Instant getEndAt() { return endAt; }
    public void setEndAt(java.time.Instant value) { this.endAt = value; }
    public String getStatus() { return status; }
    public void setStatus(String value) { this.status = value; }
    public java.time.Instant getSignedAt() { return signedAt; }
    public void setSignedAt(java.time.Instant value) { this.signedAt = value; }
    public String getSignInSource() { return signInSource; }
    public void setSignInSource(String value) { this.signInSource = value; }
    public java.time.Instant getCancelledAt() { return cancelledAt; }
    public void setCancelledAt(java.time.Instant value) { this.cancelledAt = value; }
    public String getCancelReason() { return cancelReason; }
    public void setCancelReason(String value) { this.cancelReason = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
    public String getRoomName() { return roomName; }
    public void setRoomName(String value) { this.roomName = value; }
    public String getSeatCode() { return seatCode; }
    public void setSeatCode(String value) { this.seatCode = value; }
    public String getLocationDescription() { return locationDescription; }
    public void setLocationDescription(String value) { this.locationDescription = value; }
}
