package com.fudan.reservation.dto.notification;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;

public class MailQuery extends com.fudan.reservation.dto.common.PageQuery {
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String recipientAccountId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String reservationId;
    @Pattern(regexp = "BEFORE_REMINDER|UNSIGNED_REMINDER|NO_SHOW_CANCELLED|RESOURCE_CANCELLED|QUALIFICATION_CANCELLED|PASSWORD_RECOVERY")
    private String templateCode;
    public String getRecipientAccountId() { return recipientAccountId; }
    public void setRecipientAccountId(String value) { this.recipientAccountId = value; }
    public String getReservationId() { return reservationId; }
    public void setReservationId(String value) { this.reservationId = value; }
    public String getTemplateCode() { return templateCode; }
    public void setTemplateCode(String value) { this.templateCode = value; }
}
