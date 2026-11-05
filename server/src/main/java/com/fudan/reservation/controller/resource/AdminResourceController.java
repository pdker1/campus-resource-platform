package com.fudan.reservation.controller.resource;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.resource.*;
import com.fudan.reservation.service.resource.ResourceService;
import com.fudan.reservation.vo.resource.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
import java.util.List;

@RestController
@RequestMapping("/api/v1/admin")
public class AdminResourceController {
    private final ResourceService resources;
    public AdminResourceController(ResourceService resources) { this.resources=resources; }
    @GetMapping("/rooms") public ApiResponse<PageResult<RoomView>> rooms(@Valid RoomQuery query) { return ApiResponse.success(resources.rooms(query)); }
    @GetMapping("/rooms/{id}") public ApiResponse<RoomView> room(@PathVariable String id) { return ApiResponse.success(resources.room(id)); }
    @PostMapping("/rooms") public ResponseEntity<ApiResponse<RoomView>> create(@Valid @RequestBody RoomCreateInput input) { return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(resources.createRoom(input))); }
    @PatchMapping("/rooms/{id}/reservation-policy") public ApiResponse<RoomView> policy(@PathVariable String id,@Valid @RequestBody PolicyInput input) { return ApiResponse.success(resources.updatePolicy(id,input)); }
    @GetMapping("/rooms/{id}/seats") public ApiResponse<List<SeatView>> seats(@PathVariable String id,@RequestParam(required=false) String resourceStatus) { return ApiResponse.success(resources.seats(id,resourceStatus)); }
    @PostMapping("/rooms/{id}/seats") public ResponseEntity<ApiResponse<SeatView>> createSeat(@PathVariable String id,@Valid @RequestBody SeatCreateInput input) { return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(resources.createSeat(id,input))); }
    @GetMapping("/seats/{id}") public ApiResponse<SeatView> seat(@PathVariable String id) { return ApiResponse.success(resources.seat(id)); }
}
