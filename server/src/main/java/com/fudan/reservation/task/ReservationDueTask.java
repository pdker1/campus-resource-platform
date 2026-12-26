package com.fudan.reservation.task;

import com.fudan.reservation.service.reservation.ReservationDueService;
import org.slf4j.*;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.context.annotation.Profile;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import java.time.Clock;

@Component
@Profile("local")
@EnableScheduling
@ConditionalOnProperty(name="reservation.scheduling-enabled",havingValue="true",matchIfMissing=true)
public class ReservationDueTask {
    private static final Logger LOG=LoggerFactory.getLogger(ReservationDueTask.class);
    private final ReservationDueService due;
    private final Clock clock;
    public ReservationDueTask(ReservationDueService due,Clock clock) {this.due=due;this.clock=clock;}
    @EventListener(ApplicationReadyEvent.class)
    public void onReady() { scan(); }
    @Scheduled(fixedDelayString="${reservation.due-scan-delay:PT5S}")
    public void scan() {
        try {due.catchUp(clock.instant());}
        catch(RuntimeException failure) { LOG.error("预约到期扫描未完成: {}",failure.getClass().getSimpleName()); }
    }
}
