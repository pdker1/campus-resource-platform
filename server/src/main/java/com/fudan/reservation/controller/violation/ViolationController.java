package com.fudan.reservation.controller.violation;
import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.dto.violation.*;
import com.fudan.reservation.service.violation.ViolationReviewService;
import com.fudan.reservation.vo.violation.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
@RestController
@RequestMapping("/api/v1")
public class ViolationController {
    private final ViolationReviewService service;
    public ViolationController(ViolationReviewService service) {this.service=service;}
    @GetMapping("/student/violations") public ApiResponse<PageResult<ViolationView>> mine(@Valid ViolationQuery query){return ApiResponse.success(service.mine(query));}
    @GetMapping("/student/reservation-suspensions") public ApiResponse<PageResult<SuspensionView>> mineSuspensions(@Valid PageQuery query){return ApiResponse.success(service.mySuspensions(query));}
    @com.fudan.reservation.security.ManagementPermission("violation.read")
    @GetMapping("/admin/violations") public ApiResponse<PageResult<AdminViolationView>> all(@Valid ViolationQuery query){return ApiResponse.success(service.all(query));}
    @com.fudan.reservation.security.ManagementPermission("violation.read")
    @GetMapping("/admin/students/{id}/reservation-restriction") public ApiResponse<RestrictionView> restriction(@PathVariable String id){return ApiResponse.success(service.restriction(id));}
    @com.fudan.reservation.security.ManagementPermission("violation.read")
    @GetMapping("/admin/students/{id}/reservation-suspensions") public ApiResponse<PageResult<SuspensionView>> suspensions(@PathVariable String id,@Valid PageQuery query){return ApiResponse.success(service.suspensions(id,query));}
    @com.fudan.reservation.security.ManagementPermission("violation.manage")
    @PostMapping("/admin/violations/{id}/revocations") public ApiResponse<ViolationView> revoke(@PathVariable String id,@RequestBody RevocationInput input){return ApiResponse.success(service.revoke(id,input.getReason()));}
}
