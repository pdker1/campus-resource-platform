package com.fudan.workflow;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import java.util.concurrent.*;

@Component
public class RepairTask implements DisposableBean {
    private static final Logger LOG=LoggerFactory.getLogger(RepairTask.class);
    private final RepairService service;
    private final boolean enabled;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(task->{Thread thread=new Thread(task,"repair-reconciliation");thread.setDaemon(true);return thread;});
    public RepairTask(RepairService service,@Value("${workflow.repair-scheduling-enabled:true}") boolean enabled){this.service=service;this.enabled=enabled;}
    @EventListener(ApplicationReadyEvent.class)public void start(){if(enabled)executor.scheduleWithFixedDelay(()->{try{service.tick();}catch(RuntimeException failure){LOG.warn("M3 scheduling failed ({})",failure.getClass().getSimpleName());}},0,5,TimeUnit.SECONDS);}
    @Override public void destroy(){executor.shutdownNow();}
}
