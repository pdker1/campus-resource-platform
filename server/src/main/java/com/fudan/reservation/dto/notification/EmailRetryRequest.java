package com.fudan.reservation.dto.notification;

import javax.validation.constraints.NotBlank;
import com.fudan.reservation.validation.CharacterLength;

public class EmailRetryRequest {
    private boolean acceptDuplicateRisk;
    @NotBlank @CharacterLength(max=200)
    private String reason;
    public boolean isAcceptDuplicateRisk() { return acceptDuplicateRisk; }
    public void setAcceptDuplicateRisk(boolean value) { acceptDuplicateRisk=value; }
    public String getReason() { return reason; }
    public void setReason(String value) { reason=value; }
}
