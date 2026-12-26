package com.fudan.reservation.controller.notification;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.notification.EmailRetryRequest;
import com.fudan.reservation.security.ManagementPermission;
import com.fudan.reservation.service.notification.NotificationService;
import com.fudan.reservation.service.notification.impl.BookingEmailRetryService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.notification.MailDetail;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@ManagementPermission("notification.manage")
@RequestMapping("/api/v1/admin/mock-emails")
public class BookingEmailRetryController {
    private final BookingEmailRetryService retries;
    private final NotificationService emails;
    public BookingEmailRetryController(BookingEmailRetryService retries, NotificationService emails) {
        this.retries=retries; this.emails=emails;
    }
    @PostMapping("/{id}/delivery-retries")
    public ApiResponse<MailDetail> retry(@PathVariable String id,@Valid @RequestBody EmailRetryRequest request) {
        long mail=Identifiers.optional(id);
        retries.retry(mail,request);
        return ApiResponse.success(emails.detail(mail));
    }
}
