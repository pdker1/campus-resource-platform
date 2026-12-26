package com.fudan.reservation.service.notification.impl;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.dto.notification.BookingEmailJob;
import com.fudan.reservation.mapper.notification.BookingEmailDeliveryMapper;
import com.fudan.reservation.service.notification.BookingEmailTransport;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

@Service
public class BookingEmailDeliveryService {
    private final BookingEmailDeliveryMapper deliveries;
    private final BookingEmailProperties properties;
    private final BookingEmailTransport transport;
    private final Clock clock;
    private final TransactionTemplate transactions;

    public BookingEmailDeliveryService(BookingEmailDeliveryMapper deliveries, BookingEmailProperties properties,
            BookingEmailTransport transport, Clock clock, PlatformTransactionManager manager) {
        this.deliveries = deliveries;
        this.properties = properties;
        this.transport = transport;
        this.clock = clock;
        transactions = new TransactionTemplate(manager);
        transactions.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void enqueue(long reservation, String template) {
        if (properties.isEnabled()) deliveries.enqueue(reservation, template, properties.getMaxAttempts(), clock.instant());
    }

    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    public int dispatchBatch() {
        if (!properties.isEnabled()) return 0;
        deliveries.expireLeases(clock.instant());
        int processed = 0;
        for (int index = 0; index < properties.getBatchSize(); index++) {
            BookingEmailJob job = transactions.execute(transaction -> claim());
            if (job == null) break;
            if (!"SENDING".equals(job.getStatus())) { processed++; continue; }
            BookingEmailTransport.Result result;
            try { result = transport.send(job, () -> currentEligibility(job)); }
            catch (RuntimeException unexpected) {
                result = new BookingEmailTransport.Result(BookingEmailTransport.Outcome.UNCERTAIN, "TRANSPORT_RESULT_UNKNOWN");
            }
            complete(job, result);
            processed++;
        }
        return processed;
    }

    private String currentEligibility(BookingEmailJob claimed) {
        BookingEmailJob current=deliveries.find(claimed.getId());
        Instant now=clock.instant();
        if(current==null || !"SENDING".equals(current.getStatus()) || !claimed.getLeaseToken().equals(current.getLeaseToken())
                || current.getLeaseUntil()==null || !now.isBefore(current.getLeaseUntil())) return "DELIVERY_LEASE_LOST";
        return suppressionReason(current,now);
    }

    private BookingEmailJob claim() {
        Instant now = clock.instant();
        Long id = deliveries.nextDue(now);
        if (id == null) return null;
        BookingEmailJob job = deliveries.find(id);
        String suppression = suppressionReason(job, now);
        if (suppression != null) {
            deliveries.suppress(id, suppression);
            job.setStatus("SUPPRESSED");
            return job;
        }
        String token = UUID.randomUUID().toString();
        deliveries.claim(id, token, now.plusSeconds(60));
        job.setLeaseToken(token);
        job.setAttemptCount(job.getAttemptCount() + 1);
        job.setStatus("SENDING");
        return job;
    }

    public static String suppressionReason(BookingEmailJob job, Instant now) {
        if (job == null || !SmtpBookingEmailTransport.BOOKING_TEMPLATES.contains(job.getTemplateCode())
                || job.getReservationStatus() == null) return "SOURCE_EXCLUDED";
        if ("BEFORE_REMINDER".equals(job.getTemplateCode())) {
            if (!"RESERVED".equals(job.getReservationStatus()) || !now.isBefore(job.getReservationStartAt())) return "REMINDER_EXPIRED";
        }
        if ("UNSIGNED_REMINDER".equals(job.getTemplateCode())) {
            if (!"RESERVED".equals(job.getReservationStatus()) || !now.isBefore(job.getReservationStartAt().plusSeconds(900))) return "REMINDER_EXPIRED";
        }
        return null;
    }

    private void complete(BookingEmailJob job, BookingEmailTransport.Result result) {
        Instant now = clock.instant();
        String status;
        switch (result.outcome) {
            case SUPPRESSED: status = "SUPPRESSED"; break;
            case ACCEPTED: status = "ACCEPTED"; break;
            case UNCERTAIN: status = "UNCERTAIN"; break;
            case PERMANENT_FAILURE: status = "FAILED"; break;
            default: status = job.getAttemptCount() >= job.getAttemptLimit() ? "FAILED" : "RETRY";
        }
        long multiplier = Math.min(16, 1L << Math.min(4, job.getAttemptCount() - 1));
        Instant next = now.plusSeconds(properties.getRetryDelaySeconds() * multiplier);
        deliveries.finish(job.getId(), job.getLeaseToken(), status, next,
                "ACCEPTED".equals(status) ? now : null, result.errorCode);
    }
}
