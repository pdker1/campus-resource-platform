package com.fudan.reservation.dto.notification;

/** Internal joined outbox projection, never returned as an HTTP payload. */
public class BookingEmailJob {
    private Long id;
    private Long mockEmailId;
    private String status;
    private Integer attemptCount;
    private Integer attemptLimit;
    private java.time.Instant nextAttemptAt;
    private String leaseToken;
    private java.time.Instant leaseUntil;
    private java.time.Instant acceptedAt;
    private String lastErrorCode;
    private String templateCode;
    private String recipientEmail;
    private String subject;
    private String body;
    private String reservationStatus;
    private java.time.Instant reservationStartAt;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public Long getMockEmailId() { return mockEmailId; }
    public void setMockEmailId(Long value) { this.mockEmailId = value; }
    public String getStatus() { return status; }
    public void setStatus(String value) { this.status = value; }
    public Integer getAttemptCount() { return attemptCount; }
    public void setAttemptCount(Integer value) { this.attemptCount = value; }
    public Integer getAttemptLimit() { return attemptLimit; }
    public void setAttemptLimit(Integer value) { this.attemptLimit = value; }
    public java.time.Instant getNextAttemptAt() { return nextAttemptAt; }
    public void setNextAttemptAt(java.time.Instant value) { this.nextAttemptAt = value; }
    public String getLeaseToken() { return leaseToken; }
    public void setLeaseToken(String value) { this.leaseToken = value; }
    public java.time.Instant getLeaseUntil() { return leaseUntil; }
    public void setLeaseUntil(java.time.Instant value) { this.leaseUntil = value; }
    public java.time.Instant getAcceptedAt() { return acceptedAt; }
    public void setAcceptedAt(java.time.Instant value) { this.acceptedAt = value; }
    public String getLastErrorCode() { return lastErrorCode; }
    public void setLastErrorCode(String value) { this.lastErrorCode = value; }
    public String getTemplateCode() { return templateCode; }
    public void setTemplateCode(String value) { this.templateCode = value; }
    public String getRecipientEmail() { return recipientEmail; }
    public void setRecipientEmail(String value) { this.recipientEmail = value; }
    public String getSubject() { return subject; }
    public void setSubject(String value) { this.subject = value; }
    public String getBody() { return body; }
    public void setBody(String value) { this.body = value; }
    public String getReservationStatus() { return reservationStatus; }
    public void setReservationStatus(String value) { this.reservationStatus = value; }
    public java.time.Instant getReservationStartAt() { return reservationStartAt; }
    public void setReservationStartAt(java.time.Instant value) { this.reservationStartAt = value; }
}
