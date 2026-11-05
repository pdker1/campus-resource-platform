package com.fudan.reservation.service.violation.impl;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.dto.violation.ViolationQuery;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.*;
import com.fudan.reservation.mapper.violation.ViolationReviewMapper;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.service.reservation.ReservationDueService;
import com.fudan.reservation.service.violation.*;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.violation.*;
import org.springframework.beans.BeanUtils;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
@Service
public class ViolationReviewServiceImpl implements ViolationReviewService {
    private final ViolationReviewMapper mapper;private final ViolationService violations;private final AccountSessionManager sessions;
    private final AccountMapper accounts;private final StudentMapper students;private final OperationLogMapper audit;
    private final ReservationDueService due;private final Clock clock;private final TransactionTemplate tx;
    public ViolationReviewServiceImpl(ViolationReviewMapper mapper,ViolationService violations,AccountSessionManager sessions,AccountMapper accounts,StudentMapper students,OperationLogMapper audit,ReservationDueService due,Clock clock,PlatformTransactionManager manager) {
        this.mapper=mapper;this.violations=violations;this.sessions=sessions;this.accounts=accounts;this.students=students;this.audit=audit;this.due=due;this.clock=clock;this.tx=new TransactionTemplate(manager);tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }
    private long id(String raw) {Long id=Identifiers.optional(raw);if(id==null)throw new BusinessException(ErrorCode.INVALID_PARAMETER);return id;}
    private LoginAccount admin() {LoginAccount account=sessions.currentAccount();if(!"ADMIN".equals(account.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);return account;}
    private long mineId() {LoginAccount account=sessions.currentAccount();if(!"STUDENT".equals(account.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);return id(accounts.identity(account.getId()).getStudentId());}
    private Boolean revoked(String raw) {if(raw==null)return null;if(!"true".equals(raw)&&!"false".equals(raw))throw new BusinessException(ErrorCode.INVALID_PARAMETER);return Boolean.valueOf(raw);}
    private ViolationView base(ViolationView row) {ViolationView view=new ViolationView();BeanUtils.copyProperties(row,view);return view;}
    public PageResult<ViolationView> mine(ViolationQuery query) {
        if(query.getStudentId()!=null)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        long student=mineId();Boolean filter=revoked(query.getRevoked());
        return new PageResult<>(mapper.list(student,filter,query.getPageSize(),((long)query.getPageNo()-1)*query.getPageSize()).stream().map(this::base).collect(Collectors.toList()),mapper.count(student,filter),query.getPageNo(),query.getPageSize());
    }
    public PageResult<AdminViolationView> all(ViolationQuery query) {admin();Long student=Identifiers.optional(query.getStudentId());Boolean filter=revoked(query.getRevoked());return new PageResult<>(mapper.list(student,filter,query.getPageSize(),((long)query.getPageNo()-1)*query.getPageSize()),mapper.count(student,filter),query.getPageNo(),query.getPageSize());}
    public PageResult<SuspensionView> mySuspensions(PageQuery query) {return page(mineId(),query);}
    public PageResult<SuspensionView> suspensions(String student,PageQuery query) {admin();long value=id(student);requireStudent(value);return page(value,query);}
    private PageResult<SuspensionView> page(long student,PageQuery query) {
        List<SuspensionView> list=mapper.suspensions(student,query.getPageSize(),((long)query.getPageNo()-1)*query.getPageSize());
        Map<String,List<String>> bases=new HashMap<>();
        if(!list.isEmpty())for(ViolationReviewMapper.BasisRow row:mapper.bases(list.stream().map(SuspensionView::getId).collect(Collectors.toList())))bases.computeIfAbsent(row.getSuspensionId(),key->new ArrayList<>()).add(row.getViolationId());
        for(SuspensionView row:list)row.setBasisViolationIds(bases.getOrDefault(row.getId(),Collections.emptyList()));
        return new PageResult<>(list,mapper.suspensionCount(student),query.getPageNo(),query.getPageSize());
    }
    public RestrictionView restriction(String student) {admin();long value=id(student);requireStudent(value);return violations.restriction(value,clock.instant());}
    private void requireStudent(long id) {if(students.view(id)==null)throw new BusinessException(ErrorCode.NOT_FOUND);}
    public ViolationView revoke(String rawId,String reason) {
        LoginAccount admin=admin();long id=id(rawId);
        if(reason==null || reason.trim().isEmpty() || reason.codePointCount(0,reason.length())>500)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        ViolationView observed=mapper.view(id);if(observed==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        long student=id(observed.getStudentId());Long account=students.selectById(student).getAccountId();
        while(true) {
            due.catchUpFor(student,null,clock.instant());
            try {return tx.execute(transaction->{
                try {
                    accounts.lock(account);mapper.lock(id);sessions.currentAccount();
                    ViolationView current=mapper.view(id);if(current.getRevokedAt()!=null)return current;
                    Instant now=clock.instant();if(due.hasDue(student,now))throw new CatchUpRequired();
                    mapper.revoke(id,admin.getId(),reason,now);mapper.recalculate(id,now);
                    audit.insertManagement(admin.getId(),"REVOKE_VIOLATION","VIOLATION",id,"违约 "+id,reason,Digests.sha256("REVOKE_VIOLATION:"+UUID.randomUUID()),now);
                    return mapper.view(id);
                }catch(DataAccessException failure){throw new BusinessException(ErrorCode.EXECUTION_FAILED);}
            });}catch(CatchUpRequired retry) { /* 不把补齐节点包含在撤销事务内。 */ }
        }
    }
    private static class CatchUpRequired extends RuntimeException {}
}
