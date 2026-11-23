package com.fudan.reservation.controller.audit;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.audit.OperationLogQuery;
import com.fudan.reservation.service.audit.AuditService;
import com.fudan.reservation.vo.audit.OperationLogView;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@com.fudan.reservation.security.ManagementPermission("audit.read")
@RestController
@RequestMapping("/api/v1/admin/operation-logs")
public class OperationLogController {
    private final AuditService audit;
    public OperationLogController(AuditService audit) { this.audit=audit; }
    @GetMapping public ApiResponse<PageResult<OperationLogView>> list(@Valid OperationLogQuery query) { return ApiResponse.success(audit.list(query)); }
}
