package com.fudan.reservation.controller.resource;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.resource.MaintenanceStateInput;
import com.fudan.reservation.service.resource.RoomMaintenanceService;
import com.fudan.reservation.vo.resource.MaintenanceSourceView;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import javax.validation.Valid;

@RestController
@RequestMapping("/internal/v1/rooms/{roomId}/maintenance-orders/{workOrderId}")
public class InternalMaintenanceController {
    private final RoomMaintenanceService maintenance;

    public InternalMaintenanceController(RoomMaintenanceService maintenance) { this.maintenance = maintenance; }

    @GetMapping
    public ApiResponse<MaintenanceSourceView> read(@PathVariable String roomId, @PathVariable String workOrderId) {
        return ApiResponse.success(maintenance.read(roomId, workOrderId));
    }

    @PutMapping
    public ApiResponse<MaintenanceSourceView> change(@PathVariable String roomId, @PathVariable String workOrderId,
                                                    @Valid @RequestBody MaintenanceStateInput input) {
        return ApiResponse.success(maintenance.change(roomId, workOrderId, input.getState()));
    }
}
