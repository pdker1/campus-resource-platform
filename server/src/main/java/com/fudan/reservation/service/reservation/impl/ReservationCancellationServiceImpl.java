package com.fudan.reservation.service.reservation.impl;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.service.notification.BookingNotificationService;
import com.fudan.reservation.service.reservation.ReservationCancellationService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.time.Instant;
import java.util.List;
@Service
public class ReservationCancellationServiceImpl implements ReservationCancellationService {
    private final ReservationMapper mapper;
    private final BookingNotificationService mail;
    public ReservationCancellationServiceImpl(ReservationMapper mapper,BookingNotificationService mail) {this.mapper=mapper;this.mail=mail;}
    // 调用方已按统一顺序锁定所有目标账号与预约，取消跟随管理变更事务完整提交。
    @Transactional(propagation=Propagation.MANDATORY)
    public void cancelAll(List<Reservation> list,String reason,Instant at) {
        for(Reservation r:list) {
            if(!"RESERVED".equals(r.getStatus()) && !"SIGNED".equals(r.getStatus()))continue;
            r.setStatus("CANCELLED");r.setCancelledAt(at);r.setCancelReason(reason);mapper.cancel(r);mapper.release(r.getId());
            mail.send(r,"RESOURCE_DISABLED".equals(reason)?"RESOURCE_CANCELLED":"QUALIFICATION_CANCELLED",at);
        }
    }
}
