package com.fudan.reservation.controller.resource;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.resource.ClassroomBookingInput;
import com.fudan.reservation.service.resource.ClassroomBookingService;
import com.fudan.reservation.vo.resource.ClassroomSourceView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@RequestMapping("/internal/v1/rooms/{roomId}/classroom-applications/{applicationId}")
public class InternalClassroomBookingController {
    private final ClassroomBookingService service;
    public InternalClassroomBookingController(ClassroomBookingService service){this.service=service;}
    @GetMapping public ApiResponse<ClassroomSourceView> read(@PathVariable String roomId,@PathVariable String applicationId){return ApiResponse.success(service.read(roomId,applicationId));}
    @PutMapping public ApiResponse<ClassroomSourceView> change(@PathVariable String roomId,@PathVariable String applicationId,@Valid @RequestBody ClassroomBookingInput input){return ApiResponse.success(service.change(roomId,applicationId,input));}
}
