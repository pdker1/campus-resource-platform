package com.fudan.reservation.service.violation.impl;
import java.time.*;
import java.util.*;
import com.fudan.reservation.mapper.violation.ViolationMapper;
import com.fudan.reservation.service.violation.ViolationService;
import com.fudan.reservation.vo.violation.RestrictionView;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
@Service
public class ViolationServiceImpl implements ViolationService {
    private final ViolationMapper mapper;
    public ViolationServiceImpl(ViolationMapper mapper) { this.mapper=mapper; }
    // 只在已持有目标账号锁的超时节点事务内调用，不拆分取消与处罚事实。
    @Transactional(propagation=Propagation.MANDATORY)
    public void recordNoShow(long reservation,long student,Instant at) {
        mapper.insert(reservation,student,at);
        List<Long> basis=mapper.basis(student,at.minus(Duration.ofDays(30)),at);
        if(basis.size()<3) return;
        long violation=mapper.violationId(reservation);
        mapper.suspend(student,violation,at,at.plus(Duration.ofDays(7)));
        mapper.saveBasis(mapper.suspensionId(violation),basis);
    }
    public RestrictionView restriction(long student,Instant now) {
        RestrictionView view=new RestrictionView();
        List<ViolationMapper.ActiveSuspension> active=mapper.active(student,now);
        view.setActiveSuspensionIds(active.stream().map(ViolationMapper.ActiveSuspension::getId).collect(java.util.stream.Collectors.toList()));
        view.setIsSuspended(!view.getActiveSuspensionIds().isEmpty());
        view.setSuspendedUntil(active.isEmpty()?null:active.get(0).getSuspendedUntil());
        return view;
    }
}
