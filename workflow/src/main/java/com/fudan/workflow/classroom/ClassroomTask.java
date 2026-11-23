package com.fudan.workflow.classroom;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import java.util.concurrent.*;

@Component
public class ClassroomTask implements DisposableBean {
    private static final Logger LOG=LoggerFactory.getLogger(ClassroomTask.class);
    private final ClassroomService service;
    private final boolean enabled;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(task->{Thread thread=new Thread(task,"classroom-reconciliation");thread.setDaemon(true);return thread;});
    public ClassroomTask(ClassroomService service,@Value("${workflow.classroom-scheduling-enabled:true}")boolean enabled){this.service=service;this.enabled=enabled;}
    @EventListener(ApplicationReadyEvent.class)public void start(){if(enabled)executor.scheduleWithFixedDelay(()->{try{service.tick();}catch(RuntimeException failure){LOG.warn("M2 reconciliation failed ({})",failure.getClass().getSimpleName());}},0,5,TimeUnit.SECONDS);}
    @Override public void destroy(){executor.shutdownNow();}
}
