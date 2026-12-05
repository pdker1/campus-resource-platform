package com.fudan.reservation.service.reservation.impl;

import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.mapper.resource.*;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.service.reservation.ReservationDueService;
import com.fudan.reservation.service.notification.BookingNotificationService;
import com.fudan.reservation.service.violation.ViolationService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class ReservationDueServiceImpl implements ReservationDueService {
    private final ReservationMapper reservations;
    private final RoomMapper rooms;
    private final SeatMapper seats;
    private final AccountMapper accounts;
    private final BookingNotificationService notifications;
    private final ViolationService violations;
    private final TransactionTemplate transactions;
    public ReservationDueServiceImpl(ReservationMapper reservations,RoomMapper rooms,SeatMapper seats,AccountMapper accounts,
            BookingNotificationService notifications,ViolationService violations,PlatformTransactionManager manager) {
        this.reservations=reservations;this.rooms=rooms;this.seats=seats;this.accounts=accounts;
        this.notifications=notifications;this.violations=violations;this.transactions=new TransactionTemplate(manager);
        // The account lock serializes due nodes; reads after waiting must see the winner's notification facts.
        this.transactions.setIsolationLevel(org.springframework.transaction.TransactionDefinition.ISOLATION_READ_COMMITTED);
    }
    public void catchUp(Instant now) {
        // 候选只决定哪些学生进入复核；连续预约仍在同一账号锁内按原节点顺序处理。
        process(reservations.dueCandidateStudents(now),now);
    }
    public void catchUpFor(long student,Long seat,Instant now) {
        process(reservations.relatedStudents(student,seat),now);
    }
    private void process(List<Long> students,Instant now) {
        for(long student:students) {
            while(true) {
                // 锁集合在事务外收集；锁内只做当前读，集合扩大则完整退出后重新收集。
                List<Reservation> snapshot=reservations.active(student);
                if(snapshot.isEmpty()) break;
                SortedSet<Long> roomIds=snapshot.stream().map(Reservation::getStudyRoomId).collect(Collectors.toCollection(TreeSet::new));
                SortedSet<Long> seatIds=snapshot.stream().map(Reservation::getSeatId).collect(Collectors.toCollection(TreeSet::new));
                Boolean changed=transactions.execute(status -> {
                    for(long id:roomIds) rooms.share(id);
                    for(long id:seatIds) seats.share(id);
                    Long account=reservations.accountId(student);
                    if(account==null) return false;
                    accounts.lock(account);
                    List<Reservation> current=reservations.lockActive(student);
                    if(current.stream().anyMatch(r->!roomIds.contains(r.getStudyRoomId()) || !seatIds.contains(r.getSeatId()))) {
                        status.setRollbackOnly();return true;
                    }
                    Node node=nextNode(student,current,now);
                    if(node==null) return false;
                    Reservation r=node.reservation;
                    if("AUTO".equals(node.kind)) {
                        r.setStatus("SIGNED");r.setSignedAt(node.at);r.setSignInSource("AUTO");reservations.sign(r.getId(),node.at,"AUTO");
                    } else if("END".equals(node.kind)) {
                        r.setStatus("COMPLETED");reservations.complete(r.getId());reservations.release(r.getId());
                    } else if("NO_SHOW_CANCELLED".equals(node.kind)) {
                        r.setStatus("CANCELLED");r.setCancelledAt(node.at);r.setCancelReason("NO_SHOW");reservations.cancel(r);reservations.release(r.getId());
                        violations.recordNoShow(r.getId(),student,node.at);notifications.send(r,node.kind,node.at);
                    } else notifications.send(r,node.kind,node.at);
                    return true;
                });
                if(!Boolean.TRUE.equals(changed)) break;
            }
        }
    }
    public boolean hasDue(long student,Instant now) {return nextNode(student,reservations.active(student),now)!=null;}
    private Node nextNode(long student,List<Reservation> current,Instant now) {
        Set<Long> automatic=new HashSet<>(reservations.autoEligible(student));
        Set<String> sent=new HashSet<>(reservations.sentNodes(student));
        List<Node> nodes=new ArrayList<>();
        for(Reservation r:current) {
            if("RESERVED".equals(r.getStatus()) && automatic.contains(r.getId())) nodes.add(new Node(r,r.getStartAt(),0,"AUTO"));
            if("SIGNED".equals(r.getStatus())) nodes.add(new Node(r,r.getEndAt(),1,"END"));
            Instant before=r.getStartAt().minusSeconds(900);
            if(!r.getCreatedAt().isAfter(before) && !sent.contains(r.getId()+":BEFORE_REMINDER")) nodes.add(new Node(r,before,2,"BEFORE_REMINDER"));
            if("RESERVED".equals(r.getStatus())) {
                if(!sent.contains(r.getId()+":UNSIGNED_REMINDER")) nodes.add(new Node(r,r.getStartAt().plusSeconds(600),2,"UNSIGNED_REMINDER"));
                nodes.add(new Node(r,r.getStartAt().plusSeconds(900),3,"NO_SHOW_CANCELLED"));
            }
        }
        return nodes.stream().filter(n->!n.at.isAfter(now)).min(Comparator.comparing((Node n)->n.at).thenComparingInt(n->n.priority).thenComparing(n->n.reservation.getId())).orElse(null);
    }
    private static class Node {
        final Reservation reservation;final Instant at;final int priority;final String kind;
        Node(Reservation r,Instant at,int priority,String kind) {this.reservation=r;this.at=at;this.priority=priority;this.kind=kind;}
    }
}
