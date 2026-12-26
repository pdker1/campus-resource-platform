package com.fudan.reservation.service.notification;

import com.fudan.reservation.dto.notification.BookingEmailJob;
import java.util.function.Supplier;

public interface BookingEmailTransport {
    Result send(BookingEmailJob job, Supplier<String> eligibility);

    enum Outcome { ACCEPTED, RETRYABLE, PERMANENT_FAILURE, UNCERTAIN, SUPPRESSED }

    final class Result {
        public final Outcome outcome;
        public final String errorCode;
        public Result(Outcome outcome, String errorCode) {
            this.outcome = outcome;
            this.errorCode = errorCode;
        }
    }
}
