package com.fudan.reservation.service.reservation;
import com.fudan.reservation.dto.reservation.*;
import com.fudan.reservation.vo.reservation.*;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.vo.violation.RestrictionView;
import java.util.List;
public interface ReservationService {
    CalendarView calendar();
    List<RoomAvailability> availability(AvailabilityQuery query);
    SeatMapView seatMap(String room,IntervalQuery query);
    TimeOptionsView timeOptions(String room,TimeOptionsQuery query);
    TimeOptionsView roomTimeOptions(RoomTimeOptionsQuery query);
    PageResult<ReservationView> mine(ReservationQuery query);
    ReservationView mine(String id);
    Creation create(String key,ReservationCreateInput input);
    ReservationView cancel(String id);
    ReservationView signIn(String id,SignInInput input);
    PageResult<AdminReservationView> adminList(ReservationQuery query);
    AdminReservationView adminDetail(String id);
    DisplayView display(String room);
    RestrictionView restriction();
    class Creation {
        public final ReservationView reservation;public final boolean created;
        public Creation(ReservationView reservation,boolean created) {this.reservation=reservation;this.created=created;}
    }
}
