package com.fudan.reservation.service.notification;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.dto.notification.BookingEmailJob;
import com.fudan.reservation.service.notification.impl.*;
import com.sun.mail.smtp.SMTPSendFailedException;
import org.junit.jupiter.api.Test;
import javax.mail.MessagingException;
import java.time.Instant;
import static org.junit.jupiter.api.Assertions.*;

class BookingEmailTransportTest {
    @Test void connectFailureCanRetryButUnknownDataResultRequiresReconciliation() {
        assertEquals(BookingEmailTransport.Outcome.RETRYABLE,SmtpBookingEmailTransport.classify(new MessagingException("test"),false).outcome);
        assertEquals(BookingEmailTransport.Outcome.UNCERTAIN,SmtpBookingEmailTransport.classify(new MessagingException("test"),true).outcome);
    }
    @Test void explicitSmtpRejectionsKeepTransientAndPermanentMeaning() {
        assertEquals(BookingEmailTransport.Outcome.RETRYABLE,SmtpBookingEmailTransport.classify(new SMTPSendFailedException("DATA",450,"test",null,null,null,null),true).outcome);
        assertEquals(BookingEmailTransport.Outcome.PERMANENT_FAILURE,SmtpBookingEmailTransport.classify(new SMTPSendFailedException("DATA",550,"test",null,null,null,null),true).outcome);
    }
    @Test void remindersStopAtTheirExactDeadlineButCancellationsRemainEligible() {
        Instant start=Instant.parse("2031-05-06T02:00:00Z");BookingEmailJob job=new BookingEmailJob();
        job.setReservationStatus("RESERVED");job.setReservationStartAt(start);job.setTemplateCode("BEFORE_REMINDER");
        assertNull(BookingEmailDeliveryService.suppressionReason(job,start.minusMillis(1)));
        assertEquals("REMINDER_EXPIRED",BookingEmailDeliveryService.suppressionReason(job,start));
        job.setTemplateCode("UNSIGNED_REMINDER");assertNull(BookingEmailDeliveryService.suppressionReason(job,start.plusSeconds(899)));
        assertEquals("REMINDER_EXPIRED",BookingEmailDeliveryService.suppressionReason(job,start.plusSeconds(900)));
        job.setTemplateCode("RESOURCE_CANCELLED");job.setReservationStatus("CANCELLED");
        assertNull(BookingEmailDeliveryService.suppressionReason(job,start.plusSeconds(86400)));
        job.setTemplateCode("PASSWORD_RECOVERY");assertEquals("SOURCE_EXCLUDED",BookingEmailDeliveryService.suppressionReason(job,start));
    }
    @Test void smtpIsDisabledByDefaultAndRemoteCleartextIsRejected() {
        BookingEmailProperties properties=new BookingEmailProperties();assertFalse(properties.isEnabled());
        properties.setEnabled(true);properties.setStartTlsRequired(false);properties.setHost("smtp.example.invalid");assertFalse(properties.isTransportConfigurationSafe());
        properties.setStartTlsRequired(true);assertTrue(properties.isTransportConfigurationSafe());
    }
}
