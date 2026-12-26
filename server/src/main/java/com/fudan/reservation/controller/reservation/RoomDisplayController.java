package com.fudan.reservation.controller.reservation;
import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.service.reservation.ReservationService;
import com.fudan.reservation.vo.reservation.DisplayView;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/display/rooms")
public class RoomDisplayController {
    private final ReservationService service;
    public RoomDisplayController(ReservationService service) {this.service=service;}
    @GetMapping("/{id}") public ResponseEntity<ApiResponse<DisplayView>> display(@PathVariable String id) {
        return ResponseEntity.ok().header("Cache-Control","no-store").body(ApiResponse.success(service.display(id)));
    }
}
