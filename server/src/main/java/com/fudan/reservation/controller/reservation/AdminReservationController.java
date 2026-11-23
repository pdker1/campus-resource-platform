package com.fudan.reservation.controller.reservation;
import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.reservation.ReservationQuery;
import com.fudan.reservation.service.reservation.ReservationService;
import com.fudan.reservation.vo.reservation.AdminReservationView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
@com.fudan.reservation.security.ManagementPermission("reservation.read")
@RestController
@RequestMapping("/api/v1/admin/reservations")
public class AdminReservationController {
    private final ReservationService service;
    public AdminReservationController(ReservationService service) {this.service=service;}
    @GetMapping public ApiResponse<PageResult<AdminReservationView>> list(@Valid ReservationQuery query) {return ApiResponse.success(service.adminList(query));}
    @GetMapping("/{id}") public ApiResponse<AdminReservationView> detail(@PathVariable String id) {return ApiResponse.success(service.adminDetail(id));}
}
