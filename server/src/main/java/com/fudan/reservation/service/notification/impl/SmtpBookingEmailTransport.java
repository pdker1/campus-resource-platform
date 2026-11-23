package com.fudan.reservation.service.notification.impl;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.dto.notification.BookingEmailJob;
import com.fudan.reservation.service.notification.BookingEmailTransport;
import com.sun.mail.smtp.SMTPAddressFailedException;
import com.sun.mail.smtp.SMTPSendFailedException;
import com.sun.mail.smtp.SMTPTransport;
import org.springframework.stereotype.Component;
import javax.mail.*;
import javax.mail.internet.*;
import java.time.Clock;
import java.util.*;
import java.util.function.Supplier;
import java.io.OutputStream;

@Component
public class SmtpBookingEmailTransport implements BookingEmailTransport {
    public static final Set<String> BOOKING_TEMPLATES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "BEFORE_REMINDER", "UNSIGNED_REMINDER", "NO_SHOW_CANCELLED", "RESOURCE_CANCELLED", "QUALIFICATION_CANCELLED")));
    private final BookingEmailProperties properties;
    private final Clock clock;

    public SmtpBookingEmailTransport(BookingEmailProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
    }

    public Result send(BookingEmailJob job, Supplier<String> eligibility) {
        if (!BOOKING_TEMPLATES.contains(job.getTemplateCode())) return new Result(Outcome.PERMANENT_FAILURE, "TEMPLATE_EXCLUDED");
        Properties options = new Properties();
        options.setProperty("mail.smtp.auth", Boolean.toString(!properties.getUsername().isEmpty()));
        options.setProperty("mail.smtp.starttls.enable", Boolean.toString(properties.isStartTlsRequired()));
        options.setProperty("mail.smtp.starttls.required", Boolean.toString(properties.isStartTlsRequired()));
        options.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        options.setProperty("mail.smtp.connectiontimeout", "3000");
        options.setProperty("mail.smtp.timeout", "5000");
        options.setProperty("mail.smtp.writetimeout", "5000");
        options.setProperty("mail.smtp.quitwait", "false");
        options.setProperty("mail.smtp.sendpartial", "false");
        Session session = Session.getInstance(options);
        Transport transport = null;
        boolean connected = false;
        try {
            InternetAddress recipient = new InternetAddress(job.getRecipientEmail(), true);
            recipient.validate();
            InternetAddress sender = new InternetAddress(properties.getFrom(), true);
            sender.validate();
            MimeMessage message = new MimeMessage(session);
            message.setFrom(sender);
            message.setRecipient(Message.RecipientType.TO, recipient);
            message.setSubject(job.getSubject(), "UTF-8");
            message.setText(job.getBody(), "UTF-8");
            message.setSentDate(Date.from(clock.instant()));
            message.saveChanges();
            message.setHeader("Message-ID", "<booking-email-" + job.getMockEmailId() + "@reservation.local>");
            transport = new SMTPTransport(session,null) {
                @Override protected OutputStream data() throws MessagingException {
                    checkEligibility(eligibility);
                    OutputStream output=super.data();
                    // Re-read after the server's 354 response, immediately before writing the body.
                    checkEligibility(eligibility);
                    return output;
                }
            };
            transport.connect(properties.getHost(), properties.getPort(),
                    properties.getUsername().isEmpty() ? null : properties.getUsername(),
                    properties.getUsername().isEmpty() ? null : properties.getPassword());
            connected = true;
            checkEligibility(eligibility);
            transport.sendMessage(message, message.getAllRecipients());
            return new Result(Outcome.ACCEPTED, null);
        } catch (AddressException invalid) {
            return new Result(Outcome.PERMANENT_FAILURE, "INVALID_ADDRESS");
        } catch (AuthenticationFailedException invalidCredentials) {
            return new Result(Outcome.PERMANENT_FAILURE, "SMTP_AUTH_REJECTED");
        } catch (MessagingException failure) {
            return classify(failure, connected);
        } finally {
            if (transport != null) {
                try { transport.close(); }
                catch (MessagingException ignored) { /* Closing does not undo an accepted DATA response. */ }
            }
        }
    }

    private static void checkEligibility(Supplier<String> eligibility) throws MessagingException {
        String reason=eligibility.get();
        if(reason!=null) throw new SuppressedMessage(reason);
    }
    private static class SuppressedMessage extends MessagingException {
        final String reason;
        SuppressedMessage(String reason) { super("Booking reminder became ineligible before DATA");this.reason=reason; }
    }

    public static Result classify(MessagingException failure, boolean connected) {
        if (!connected) return new Result(Outcome.RETRYABLE, "SMTP_CONNECT_FAILED");
        if (failure instanceof SendFailedException) {
            Address[] accepted = ((SendFailedException) failure).getValidSentAddresses();
            if (accepted != null && accepted.length > 0) return new Result(Outcome.UNCERTAIN, "SMTP_RESULT_UNKNOWN");
        }
        for (Exception current = failure; current != null;) {
            if (current instanceof SuppressedMessage) return new Result(Outcome.SUPPRESSED,((SuppressedMessage)current).reason);
            int code = current instanceof SMTPSendFailedException ? ((SMTPSendFailedException) current).getReturnCode()
                    : current instanceof SMTPAddressFailedException ? ((SMTPAddressFailedException) current).getReturnCode() : 0;
            if (code >= 400 && code < 500) return new Result(Outcome.RETRYABLE, "SMTP_TEMPORARY_REJECTION");
            if (code >= 500 && code < 600) return new Result(Outcome.PERMANENT_FAILURE, "SMTP_PERMANENT_REJECTION");
            current = current instanceof MessagingException ? ((MessagingException) current).getNextException() : null;
        }
        return new Result(Outcome.UNCERTAIN, "SMTP_RESULT_UNKNOWN");
    }
}
