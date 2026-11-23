package com.fudan.reservation.task;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.service.notification.impl.BookingEmailDeliveryService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

@Component
public class BookingEmailDeliveryTask implements DisposableBean {
    private static final Logger LOG = LoggerFactory.getLogger(BookingEmailDeliveryTask.class);
    private final BookingEmailProperties properties;
    private final BookingEmailDeliveryService deliveries;
    private ScheduledExecutorService executor;

    public BookingEmailDeliveryTask(BookingEmailProperties properties, BookingEmailDeliveryService deliveries) {
        this.properties = properties;
        this.deliveries = deliveries;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        if (!properties.isEnabled() || !properties.isDispatchEnabled()) return;
        executor = Executors.newSingleThreadScheduledExecutor(action -> {
            Thread thread = new Thread(action, "booking-email-delivery");
            thread.setDaemon(true);
            return thread;
        });
        executor.scheduleWithFixedDelay(this::dispatch, 0, properties.getScanDelayMs(), TimeUnit.MILLISECONDS);
    }

    private void dispatch() {
        try { deliveries.dispatchBatch(); }
        catch (RuntimeException failure) { LOG.error("Booking email queue scan failed: {}", failure.getClass().getSimpleName()); }
    }

    public void destroy() {
        if (executor != null) executor.shutdownNow();
    }
}
