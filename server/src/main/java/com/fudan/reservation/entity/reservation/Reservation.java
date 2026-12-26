package com.fudan.reservation.entity.reservation;

@com.baomidou.mybatisplus.annotation.TableName("reservation")
public class Reservation {
    private Long id;
    private Long studentId;
    private Long studyRoomId;
    private Long seatId;
    private java.time.LocalDate usageDate;
    private java.time.Instant startAt;
    private java.time.Instant endAt;
    private String status;
    private java.time.Instant signedAt;
    private String signInSource;
    private java.time.Instant cancelledAt;
    private String cancelReason;
    private byte[] requestKeyHash;
    private byte[] requestPayloadHash;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public Long getStudentId() { return studentId; }
    public void setStudentId(Long value) { this.studentId = value; }
    public Long getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(Long value) { this.studyRoomId = value; }
    public Long getSeatId() { return seatId; }
    public void setSeatId(Long value) { this.seatId = value; }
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
    public byte[] getRequestKeyHash() { return requestKeyHash; }
    public void setRequestKeyHash(byte[] value) { this.requestKeyHash = value; }
    public byte[] getRequestPayloadHash() { return requestPayloadHash; }
    public void setRequestPayloadHash(byte[] value) { this.requestPayloadHash = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
}
