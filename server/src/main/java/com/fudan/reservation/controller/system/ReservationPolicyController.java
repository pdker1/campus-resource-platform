package com.fudan.reservation.controller.system;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.system.ReservationPolicyInput;
import com.fudan.reservation.service.system.ReservationPolicyService;
import com.fudan.reservation.vo.system.ReservationPolicyView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@com.fudan.reservation.security.ManagementPermission("system.settings.manage")
@RestController
@RequestMapping("/api/v1/admin/system/reservation-policy")
public class ReservationPolicyController {
    private final ReservationPolicyService policies;
    public ReservationPolicyController(ReservationPolicyService policies) { this.policies = policies; }
    @GetMapping public ApiResponse<ReservationPolicyView> get() { return ApiResponse.success(policies.get()); }
    @PatchMapping public ApiResponse<ReservationPolicyView> update(@Valid @RequestBody ReservationPolicyInput input) {
        return ApiResponse.success(policies.update(input));
    }
}
