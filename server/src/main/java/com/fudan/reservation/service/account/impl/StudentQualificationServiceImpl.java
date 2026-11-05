package com.fudan.reservation.service.account.impl;
import com.fudan.reservation.entity.account.*;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.*;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.service.account.StudentQualificationService;
import com.fudan.reservation.service.reservation.*;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.StudentView;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.*;
import java.util.*;
@Service
public class StudentQualificationServiceImpl implements StudentQualificationService {
    private final StudentMapper students;private final AccountMapper accounts;private final ReservationMapper reservations;
    private final AccountSessionManager sessions;private final OperationLogMapper audit;private final ReservationDueService due;
    private final ReservationCancellationService cancellations;private final Clock clock;private final TransactionTemplate tx;
    public StudentQualificationServiceImpl(StudentMapper students,AccountMapper accounts,ReservationMapper reservations,AccountSessionManager sessions,OperationLogMapper audit,ReservationDueService due,ReservationCancellationService cancellations,Clock clock,PlatformTransactionManager manager) {
        this.students=students;this.accounts=accounts;this.reservations=reservations;this.sessions=sessions;this.audit=audit;this.due=due;this.cancellations=cancellations;this.clock=clock;this.tx=new TransactionTemplate(manager);tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }
    public StudentView disable(String rawId,String status) {
        LoginAccount admin=sessions.currentAccount();if(!"ADMIN".equals(admin.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);
        Long id=Identifiers.optional(rawId);if(id==null || !"DISABLED".equals(status))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        StudentView observed=students.view(id);if(observed==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        while(true) {
            due.catchUpFor(id,null,clock.instant());
            try {return tx.execute(transaction->{
                try {
                    accounts.lock(Long.parseLong(observed.getAccountId()));StudentProfile profile=students.lock(id);
                    sessions.currentAccount();
                    if("DISABLED".equals(profile.getQualificationStatus()))return students.view(id);
                    Instant now=clock.instant();if(due.hasDue(id,now))throw new CatchUpRequired();
                    students.disable(id,now);accounts.invalidate(profile.getAccountId());
                    cancellations.cancelAll(reservations.lockActive(id),"QUALIFICATION_DISABLED",now);
                    audit.insertManagement(admin.getId(),"DISABLE_STUDENT","STUDENT",id,observed.getLoginName(),null,Digests.sha256("DISABLE_STUDENT:"+UUID.randomUUID()),now);
                    return students.view(id);
                } catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED);}
            });}catch(CatchUpRequired retry) { /* 释放账号锁后独立补齐，再重新停用。 */ }
        }
    }
    private static class CatchUpRequired extends RuntimeException {}
}
