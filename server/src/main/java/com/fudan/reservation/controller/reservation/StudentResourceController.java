package com.fudan.reservation.controller.reservation;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.resource.StudentRoomQuery;
import com.fudan.reservation.service.resource.ResourceService;
import com.fudan.reservation.vo.resource.RoomView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
import java.util.List;

/** B02 / B04仅展示有资格资源；预约时段、余位和选座在预约阶段实现。 */
@RestController
@RequestMapping("/api/v1/student/rooms")
public class StudentResourceController {
    private final ResourceService resources;
    public StudentResourceController(ResourceService resources) { this.resources=resources; }
    @GetMapping public ApiResponse<List<RoomView>> list(@Valid StudentRoomQuery query) { return ApiResponse.success(resources.studentRooms(query)); }
    @GetMapping("/{id}") public ApiResponse<RoomView> detail(@PathVariable String id) { return ApiResponse.success(resources.studentRoom(id)); }
}
