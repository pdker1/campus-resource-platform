package com.fudan.reservation.security;

import com.fudan.reservation.exception.*;
import org.springframework.stereotype.Component;
import javax.annotation.PreDestroy;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** 仍为同步整批导入，仅并行准备独立随机盐散列，不持有数据库事务或增加异步业务状态。 */
@Component
public class PasswordBatchHasher {
    private final PasswordHasher passwords;
    private final ExecutorService workers;
    public PasswordBatchHasher(PasswordHasher passwords) {
        this.passwords=passwords;
        AtomicInteger sequence=new AtomicInteger();
        workers=Executors.newFixedThreadPool(Math.max(1,Math.min(4,Runtime.getRuntime().availableProcessors())),task->{
            Thread thread=new Thread(task,"password-hash-"+sequence.incrementAndGet());thread.setDaemon(true);return thread;
        });
    }
    public List<String> hash(String password,int count) {
        List<Future<String>> pending=new ArrayList<>();
        for(int i=0;i<count;i++)pending.add(workers.submit(()->passwords.hash(password)));
        List<String> hashes=new ArrayList<>();
        try {for(Future<String> task:pending)hashes.add(task.get());return hashes;}
        catch(InterruptedException interrupted) {Thread.currentThread().interrupt();throw failed();}
        catch(ExecutionException failure) {throw failed();}
        finally {for(Future<String> task:pending)if(!task.isDone())task.cancel(true);}
    }
    private BusinessException failed() {return new BusinessException(ErrorCode.EXECUTION_FAILED,"初始密码准备未完成，本批未导入",null);}
    @PreDestroy public void stop() {workers.shutdownNow();}
}
