package com.fudan.reservation.service.reservation.impl;

import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.mapper.resource.ClassroomBookingStore.Block;
import com.fudan.reservation.util.ReservationTime;
import com.fudan.reservation.vo.reservation.SeatAvailability;
import com.fudan.reservation.vo.reservation.TimeOptionsView;
import com.fudan.reservation.vo.resource.RoomView;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DailySeatHoursTest {
    private final LocalDate day = LocalDate.of(2031, 5, 6);
    private Instant at(int hour) { return ReservationTime.hour(day, hour); }

    @Test void unionRequiresOneSeatThroughoutAndHonorsRoomStudentAndPowerConstraints() {
        RoomView first = room("1",8,15), second = room("2",10,15);
        List<RoomView> rooms = Arrays.asList(first,second);
        List<SeatAvailability> seats = Arrays.asList(seat("101","1",true),seat("102","1",false),seat("201","2",true));
        List<Reservation> occupied = Arrays.asList(
                booking(2,101,11,13), booking(3,102,10,11),
                booking(1,999,13,14)); // 本人同时在筛选范围之外的预约
        DailySeatHours hours = new DailySeatHours(day,1,occupied,
                Collections.singletonList(new Block(2,at(9),at(12))));
        assertEquals(Arrays.asList(11),options(hours,rooms,seats,10,null,4).getEndHours());
        assertEquals(Arrays.asList(9,10,11,12,14),options(hours,rooms,seats,null,null,4).getStartHours());
        assertEquals(Arrays.asList(12,13),options(hours,rooms,seats,11,false,4).getEndHours());
        assertEquals(Collections.emptyList(),options(hours,rooms,seats,11,true,4).getEndHours());
        assertEquals(Collections.singletonList(13),options(hours,rooms,seats,12,true,4).getEndHours());
        assertEquals(Collections.singletonList(12),options(hours,rooms,seats,11,false,1).getEndHours());
        second.setMaintenanceBlocked(true);
        assertEquals(Collections.emptyList(),options(hours,rooms,seats,12,true,4).getEndHours());
    }

    private TimeOptionsView options(DailySeatHours hours,List<RoomView> rooms,List<SeatAvailability> seats,Integer start,Boolean power,int limit) {
        TimeOptionsView result = new TimeOptionsView();
        result.setMaxSingleHours(limit);
        hours.fill(result,rooms,seats,start,power,at(8));
        return result;
    }
    private RoomView room(String id,int open,int close) {
        RoomView room = new RoomView();
        room.setId(id); room.setOpenHour(open); room.setCloseHour(close); room.setResourceStatus("ENABLED");
        return room;
    }
    private SeatAvailability seat(String id,String room,boolean power) {
        SeatAvailability seat = new SeatAvailability();
        seat.setId(id); seat.setStudyRoomId(room); seat.setResourceStatus("ENABLED"); seat.setHasPower(power);
        return seat;
    }
    private Reservation booking(long student,long seat,int start,int end) {
        Reservation booking = new Reservation();
        booking.setStudentId(student); booking.setSeatId(seat); booking.setStartAt(at(start)); booking.setEndAt(at(end));
        return booking;
    }
}
