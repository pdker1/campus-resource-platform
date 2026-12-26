package com.fudan.reservation.service.system;

import com.fudan.reservation.dto.system.ReservationPolicyInput;
import com.fudan.reservation.vo.system.ReservationPolicyView;

public interface ReservationPolicyService {
    ReservationPolicyView get();
    ReservationPolicyView update(ReservationPolicyInput input);
    int currentMaxHours();
    int lockedMaxHours();
}
