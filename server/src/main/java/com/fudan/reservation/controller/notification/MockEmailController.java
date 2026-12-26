package com.fudan.reservation.controller.notification;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.notification.MailQuery;
import com.fudan.reservation.service.notification.NotificationService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.notification.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@com.fudan.reservation.security.ManagementPermission("notification.read")
@RestController
@RequestMapping("/api/v1/admin/mock-emails")
public class MockEmailController {
    private final NotificationService emails;
    public MockEmailController(NotificationService emails) { this.emails=emails; }
    @GetMapping public ApiResponse<PageResult<MailSummary>> list(@Valid MailQuery query) { return ApiResponse.success(emails.list(query)); }
    @GetMapping("/{id}") public ApiResponse<MailDetail> detail(@PathVariable String id) { return ApiResponse.success(emails.detail(Identifiers.optional(id))); }
}
