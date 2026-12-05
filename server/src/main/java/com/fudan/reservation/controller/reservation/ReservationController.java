package com.fudan.reservation.controller.reservation;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.reservation.*;
import com.fudan.reservation.service.reservation.ReservationService;
import com.fudan.reservation.vo.reservation.*;
import com.fudan.reservation.vo.violation.RestrictionView;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
import java.util.List;

@RestController
@RequestMapping("/api/v1/student")
public class ReservationController {
    private final ReservationService service;
    public ReservationController(ReservationService service) {this.service=service;}
    @GetMapping("/reservation-calendar") public ApiResponse<CalendarView> calendar() {return ApiResponse.success(service.calendar());}
    @GetMapping("/room-availability") public ApiResponse<List<RoomAvailability>> availability(AvailabilityQuery query) {return ApiResponse.success(service.availability(query));}
    @GetMapping("/rooms/{id}/seat-map") public ApiResponse<SeatMapView> seats(@PathVariable String id,IntervalQuery query) {return ApiResponse.success(service.seatMap(id,query));}
    @GetMapping("/rooms/{id}/time-options") public ApiResponse<TimeOptionsView> options(@PathVariable String id,TimeOptionsQuery query) {return ApiResponse.success(service.timeOptions(id,query));}
    @GetMapping("/room-time-options")
    public ApiResponse<TimeOptionsView> roomOptions(@Valid RoomTimeOptionsQuery query) {
        return ApiResponse.success(service.roomTimeOptions(query));
    }
    @GetMapping("/reservations") public ApiResponse<PageResult<ReservationView>> mine(@Valid ReservationQuery query) {return ApiResponse.success(service.mine(query));}
    @GetMapping("/reservations/{id}") public ApiResponse<ReservationView> detail(@PathVariable String id) {return ApiResponse.success(service.mine(id));}
    @PostMapping("/reservations") public ResponseEntity<ApiResponse<ReservationView>> create(@RequestHeader(value="Idempotency-Key",required=false) String key,@RequestBody ReservationCreateInput input) {
        ReservationService.Creation result=service.create(key,input);
        return ResponseEntity.status(result.created?201:200).body(ApiResponse.success(result.reservation));
    }
    @PostMapping("/reservations/{id}/cancellations") public ApiResponse<ReservationView> cancel(@PathVariable String id,@RequestBody(required=false) java.util.Map<String,Object> body) {if(body!=null)throw new com.fudan.reservation.exception.BusinessException(com.fudan.reservation.exception.ErrorCode.INVALID_PARAMETER);return ApiResponse.success(service.cancel(id));}
    @PostMapping("/reservations/{id}/sign-ins") public ApiResponse<ReservationView> sign(@PathVariable String id,@RequestBody SignInInput input) {return ApiResponse.success(service.signIn(id,input));}
    @GetMapping("/reservation-restriction") public ApiResponse<RestrictionView> restriction() {return ApiResponse.success(service.restriction());}
}
