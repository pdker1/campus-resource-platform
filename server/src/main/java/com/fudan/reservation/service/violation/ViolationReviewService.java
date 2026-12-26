package com.fudan.reservation.service.violation;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.dto.violation.ViolationQuery;
import com.fudan.reservation.vo.violation.*;
public interface ViolationReviewService {
    PageResult<ViolationView> mine(ViolationQuery query);
    PageResult<AdminViolationView> all(ViolationQuery query);
    PageResult<SuspensionView> mySuspensions(PageQuery query);
    PageResult<SuspensionView> suspensions(String student,PageQuery query);
    RestrictionView restriction(String student);
    ViolationView revoke(String id,String reason);
}
