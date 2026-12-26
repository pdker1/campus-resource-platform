package com.fudan.reservation.controller.resource;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.dto.resource.*;
import com.fudan.reservation.security.ManagementPermission;
import com.fudan.reservation.service.resource.ClassroomBookingService;
import com.fudan.reservation.vo.resource.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
import java.util.*;

@RestController
@RequestMapping("/api/v1")
public class ClassroomBookingController {
    private final ClassroomBookingService service;
    public ClassroomBookingController(ClassroomBookingService service){this.service=service;}
    @GetMapping("/classroom-booking/calendar") public ApiResponse<Map<String,Object>> calendar(){return ApiResponse.success(service.calendar());}
    @GetMapping("/classroom-booking/rooms") public ApiResponse<List<RoomView>> rooms(){return ApiResponse.success(service.candidates());}
    @GetMapping("/classroom-booking/rooms/{id}") public ApiResponse<RoomView> room(@PathVariable String id){return ApiResponse.success(service.candidate(id));}
    @GetMapping("/classroom-booking/rooms/{id}/availability") public ApiResponse<Map<String,Object>> availability(@PathVariable String id,@RequestParam String usageDate,@RequestParam String startAt,@RequestParam String endAt){return ApiResponse.success(service.availability(id,usageDate,startAt,endAt));}
    @ManagementPermission("classroom.configure")
    @GetMapping("/admin/classroom-applicants") public ApiResponse<PageResult<Map<String,Object>>> applicants(@Valid PageQuery query,@RequestParam(required=false) String keyword){return ApiResponse.success(service.applicants(query,keyword));}
    @ManagementPermission("classroom.configure")
    @PatchMapping("/admin/classroom-applicants/{id}") public ApiResponse<Map<String,Object>> applicant(@PathVariable String id,@Valid @RequestBody ClassroomApplicantInput input){return ApiResponse.success(service.updateApplicant(id,input));}
    @ManagementPermission("classroom.configure")
    @PatchMapping("/admin/rooms/{id}/classroom-booking") public ApiResponse<RoomView> toggle(@PathVariable String id,@Valid @RequestBody ClassroomSwitchInput input){return ApiResponse.success(service.switchRoom(id,input.enabled));}
}
