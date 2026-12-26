package com.fudan.reservation.vo.notification;



public class MailSummary {
    private String id;
    private String recipientAccountId;
    private String recipientEmail;
    private String reservationId;
    private String templateCode;
    private String subject;
    private java.time.Instant occurredAt;
    private java.time.Instant createdAt;
    public String getId() { return id; }
    public void setId(String value) { this.id = value; }
    public String getRecipientAccountId() { return recipientAccountId; }
    public void setRecipientAccountId(String value) { this.recipientAccountId = value; }
    public String getRecipientEmail() { return recipientEmail; }
    public void setRecipientEmail(String value) { this.recipientEmail = value; }
    public String getReservationId() { return reservationId; }
    public void setReservationId(String value) { this.reservationId = value; }
    public String getTemplateCode() { return templateCode; }
    public void setTemplateCode(String value) { this.templateCode = value; }
    public String getSubject() { return subject; }
    public void setSubject(String value) { this.subject = value; }
    public java.time.Instant getOccurredAt() { return occurredAt; }
    public void setOccurredAt(java.time.Instant value) { this.occurredAt = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    private String deliveryStatus;
    public String getDeliveryStatus() { return deliveryStatus; }
    public void setDeliveryStatus(String value) { deliveryStatus=value; }
    private Integer deliveryAttemptCount;
    public Integer getDeliveryAttemptCount() { return deliveryAttemptCount; }
    public void setDeliveryAttemptCount(Integer value) { deliveryAttemptCount=value; }
    private Integer deliveryAttemptLimit;
    public Integer getDeliveryAttemptLimit() { return deliveryAttemptLimit; }
    public void setDeliveryAttemptLimit(Integer value) { deliveryAttemptLimit=value; }
    private java.time.Instant deliveryNextAttemptAt;
    public java.time.Instant getDeliveryNextAttemptAt() { return deliveryNextAttemptAt; }
    public void setDeliveryNextAttemptAt(java.time.Instant value) { deliveryNextAttemptAt=value; }
    private java.time.Instant deliveryAcceptedAt;
    public java.time.Instant getDeliveryAcceptedAt() { return deliveryAcceptedAt; }
    public void setDeliveryAcceptedAt(java.time.Instant value) { deliveryAcceptedAt=value; }
    private String deliveryLastErrorCode;
    public String getDeliveryLastErrorCode() { return deliveryLastErrorCode; }
    public void setDeliveryLastErrorCode(String value) { deliveryLastErrorCode=value; }
}
