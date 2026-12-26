package com.fudan.reservation.service.reservation.impl;

import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.mapper.resource.ClassroomBookingStore.Block;
import com.fudan.reservation.util.ReservationTime;
import com.fudan.reservation.vo.reservation.SeatAvailability;
import com.fudan.reservation.vo.reservation.TimeOptionsView;
import com.fudan.reservation.vo.resource.RoomView;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/** 一次读取中的小时占用。每个连续区间始终属于同一个座位。 */
final class DailySeatHours {
    private static final BitSet NO_BLOCKS = new BitSet(24);
    private final Instant[] boundaries = new Instant[25];
    private final BitSet studentBlocks = new BitSet(24);
    private final Map<String, BitSet> roomBlocks = new HashMap<>();
    private final Map<String, BitSet> seatBlocks = new HashMap<>();

    DailySeatHours(LocalDate day, long studentId, List<Reservation> occupied, List<Block> classroomBlocks) {
        for (int hour = 0; hour <= 24; hour++) boundaries[hour] = ReservationTime.hour(day, hour);
        for (Reservation booking : occupied) {
            BitSet hours = booking.getStudentId() == studentId ? studentBlocks
                    : seatBlocks.computeIfAbsent(booking.getSeatId().toString(), key -> new BitSet(24));
            block(hours, booking.getStartAt(), booking.getEndAt());
        }
        for (Block interval : classroomBlocks) {
            block(roomBlocks.computeIfAbsent(Long.toString(interval.room), key -> new BitSet(24)), interval.start, interval.end);
        }
    }

    private void block(BitSet hours, Instant start, Instant end) {
        for (int hour = 0; hour < 24; hour++) {
            if (start.isBefore(boundaries[hour + 1]) && end.isAfter(boundaries[hour])) hours.set(hour);
        }
    }

    void fill(TimeOptionsView result, List<RoomView> rooms, List<SeatAvailability> seats, Integer startHour, Boolean power, Instant now) {
        Map<String, RoomView> roomsById = new HashMap<>();
        for (RoomView room : rooms) roomsById.put(room.getId(), room);
        SortedSet<Integer> starts = new TreeSet<>();
        int latestEnd = -1;
        for (SeatAvailability seat : seats) {
            RoomView room = roomsById.get(seat.getStudyRoomId());
            if (room.getMaintenanceBlocked() || !"ENABLED".equals(room.getResourceStatus())
                    || !"ENABLED".equals(seat.getResourceStatus()) || power != null && !power.equals(seat.getHasPower())) continue;
            BitSet roomHours = roomBlocks.getOrDefault(room.getId(), NO_BLOCKS);
            BitSet seatHours = seatBlocks.getOrDefault(seat.getId(), NO_BLOCKS);
            int nextBlocked = room.getCloseHour();
            for (int hour = room.getCloseHour() - 1; hour >= room.getOpenHour() && boundaries[hour].isAfter(now); hour--) {
                if (studentBlocks.get(hour) || roomHours.get(hour) || seatHours.get(hour)) {
                    nextBlocked = hour;
                } else {
                    starts.add(hour);
                    if (startHour != null && hour == startHour) {
                        latestEnd = Math.max(latestEnd, Math.min(nextBlocked, hour + result.getMaxSingleHours()));
                    }
                }
            }
        }
        List<Integer> ends = new ArrayList<>();
        if (startHour != null) {
            for (int hour = startHour + 1; hour <= latestEnd; hour++) ends.add(hour);
        }
        result.setStartHours(new ArrayList<>(starts));
        result.setEndHours(ends);
    }
}
