package com.fudan.reservation.controller.statistics;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.statistics.StatisticsQuery;
import com.fudan.reservation.service.statistics.StatisticsService;
import com.fudan.reservation.vo.statistics.*;
import org.springframework.web.bind.annotation.*;

@com.fudan.reservation.security.ManagementPermission("statistics.read")
@RestController
@RequestMapping("/api/v1/admin/statistics")
public class StatisticsController {
    private final StatisticsService service;
    public StatisticsController(StatisticsService service) { this.service = service; }
    @GetMapping("/summary")
    public ApiResponse<StatisticsSummary> summary(StatisticsQuery query) {
        return ApiResponse.success(service.summary(query));
    }
    @GetMapping("/hourly-occupancy")
    public ApiResponse<HourlyOccupancy> hourly(StatisticsQuery query) {
        return ApiResponse.success(service.hourly(query));
    }
}
