package com.fudan.reservation.service.notification.impl;
import java.time.*;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.mapper.notification.MockEmailMapper;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.service.notification.BookingNotificationService;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.reservation.ReservationView;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
@Service
public class BookingNotificationServiceImpl implements BookingNotificationService {
    private final MockEmailMapper mail;
    private final ReservationMapper reservations;
    private final AccountMapper accounts;
    private final BookingEmailDeliveryService deliveries;
    public BookingNotificationServiceImpl(MockEmailMapper mail,ReservationMapper reservations,AccountMapper accounts,BookingEmailDeliveryService deliveries) { this.mail=mail;this.reservations=reservations;this.accounts=accounts;this.deliveries=deliveries; }
    public boolean exists(long reservation,String template) { return mail.bookingExists(reservation,template)>0; }
    @Transactional(propagation=Propagation.MANDATORY)
    public void send(Reservation r,String template,Instant at) {
        if(exists(r.getId(),template)) return;
        IdentityView student=accounts.identity(reservations.accountId(r.getStudentId()));
        ReservationView detail=reservations.view(r.getId());
        String subject="BEFORE_REMINDER".equals(template)?"预约到场提醒":"UNSIGNED_REMINDER".equals(template)?"预约尚未签到":"NO_SHOW_CANCELLED".equals(template)?"预约已取消并记录违约":"RESOURCE_CANCELLED".equals(template)?"资源关闭，预约已取消":"学生资格停用，预约已取消";
        String body=student.getName()+"，您预约的"+detail.getRoomName()+" / "+detail.getSeatCode()+"，使用日期"+r.getUsageDate()+"，"
                +r.getStartAt().atZone(ReservationTime.ZONE).toLocalTime()+"—"+(r.getEndAt().equals(ReservationTime.hour(r.getUsageDate(),24))?"24:00":r.getEndAt().atZone(ReservationTime.ZONE).toLocalTime().toString())+"。";
        if("RESOURCE_CANCELLED".equals(template) || "QUALIFICATION_CANCELLED".equals(template)) body+=r.getSignedAt()==null?"预约已取消，座位已释放，不记录违约。":"预约已取消，请结束使用座位；保留签到事实，不记录违约。";
        else body+="NO_SHOW_CANCELLED".equals(template)?"未在开始后15分钟内签到，预约已取消，座位已释放，并记录一次违约。":subject+"，请按规定完成签到。";
        mail.insertBooking(Long.parseLong(student.getAccountId()),student.getEmail(),r.getId(),template,subject,body,Digests.sha256("BOOKING:"+r.getId()+":"+template),at);
        deliveries.enqueue(r.getId(),template);
    }
}
