package com.fudan.reservation.service.resource;
import com.fudan.reservation.vo.resource.*;
public interface ResourceStateService { RoomView roomStatus(String id,String status); SeatView seatStatus(String id,String status); }
