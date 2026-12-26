package com.fudan.reservation.controller.account;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.security.ManagementPermission;
import com.fudan.reservation.service.account.RepairAssigneeService;
import com.fudan.reservation.vo.account.RepairAssigneeView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@RequestMapping("/api/v1/admin/rooms/{id}/repair-assignees")
@ManagementPermission("repair.process")
public class RepairAssigneeController {
    private final RepairAssigneeService service;
    public RepairAssigneeController(RepairAssigneeService service) {this.service=service;}
    @GetMapping public ApiResponse<PageResult<RepairAssigneeView>> list(@PathVariable("id") String roomId,@Valid PageQuery page,@RequestParam(required=false) String keyword) {return ApiResponse.success(service.list(roomId,page,keyword));}
    @GetMapping("/{accountId}") public ApiResponse<RepairAssigneeView> current(@PathVariable("id") String roomId,@PathVariable String accountId) {return ApiResponse.success(service.current(roomId,accountId));}
}
