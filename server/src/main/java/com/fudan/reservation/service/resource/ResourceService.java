package com.fudan.reservation.service.resource;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.resource.*;
import com.fudan.reservation.vo.resource.*;
import java.util.List;

public interface ResourceService {
    List<CampusView> campuses();
    List<BuildingView> buildings(String campusId);
    List<FloorView> floors(String buildingId);
    List<DepartmentView> departments();
    PageResult<RoomView> rooms(RoomQuery query);
    RoomView room(String id);
    RoomView createRoom(RoomCreateInput input);
    RoomView updatePolicy(String id, PolicyInput input);
    List<SeatView> seats(String roomId,String status);
    SeatView seat(String id);
    SeatView createSeat(String roomId,SeatCreateInput input);
    List<RoomView> studentRooms(StudentRoomQuery query);
    RoomView studentRoom(String id);
}
