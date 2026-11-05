package com.fudan.reservation.vo.notification;



public class MailDetail {
    private String id;
    private String recipientAccountId;
    private String recipientEmail;
    private String reservationId;
    private String templateCode;
    private String subject;
    private java.time.Instant occurredAt;
    private java.time.Instant createdAt;
    private String body;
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
    public String getBody() { return body; }
    public void setBody(String value) { this.body = value; }
}
