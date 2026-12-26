package com.fudan.workflow;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@RequestMapping("/api/v1/workflow/repairs")
public class RepairController {
    private final RepairService repairs;
    private final M1Client m1;
    public RepairController(RepairService repairs, M1Client m1) { this.repairs = repairs; this.m1 = m1; }

    @PostMapping
    public ResponseEntity<ApiResponse<RepairOrder>> create(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @Valid @RequestBody CreateRepairInput input) {
        return ResponseEntity.status(201).body(ApiResponse.success(repairs.create(input, key, m1.identity(authorization), authorization)));
    }

    @GetMapping
    public ApiResponse<RepairPage> list(@RequestHeader(value = "Authorization", required = false) String authorization,
            @RequestParam(required=false) String scope,
            @RequestParam(defaultValue = "1") int pageNo, @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.success(repairs.list(m1.identity(authorization), scope, pageNo, pageSize));
    }

    @GetMapping("/{id}")
    public ApiResponse<RepairOrder> detail(@PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return ApiResponse.success(repairs.detail(id, m1.identity(authorization)));
    }

    @PostMapping("/{id}/start")
    public ResponseEntity<ApiResponse<RepairOrder>> start(@PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return result(repairs.start(id, m1.identity(authorization), authorization));
    }

    @PostMapping("/{id}/completion")
    public ResponseEntity<ApiResponse<RepairOrder>> completion(@PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return result(repairs.completion(id, m1.identity(authorization), authorization));
    }

    @PostMapping("/{id}/acceptance")
    public ResponseEntity<ApiResponse<RepairOrder>> acceptance(@PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return result(repairs.acceptance(id, m1.identity(authorization), authorization));
    }

    @PostMapping("/{id}/sync")
    public ResponseEntity<ApiResponse<RepairOrder>> sync(@PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return result(repairs.sync(id, m1.identity(authorization), authorization));
    }

    @PostMapping("/{id}/assignment")
    public ResponseEntity<ApiResponse<RepairOrder>> assignment(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false) String authorization,
            @Valid @RequestBody RepairAssignmentInput input){
        return result(repairs.assignment(id,input,m1.identity(authorization),authorization));
    }
    @PostMapping("/{id}/evaluation")
    public ResponseEntity<ApiResponse<RepairOrder>> evaluation(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false) String authorization,
            @Valid @RequestBody RepairEvaluationInput input){
        return result(repairs.evaluation(id,input,m1.identity(authorization),authorization));
    }

    private ResponseEntity<ApiResponse<RepairOrder>> result(RepairOrder order) {
        if ("REJECTED".equals(order.syncStatus)) {
            return ResponseEntity.status(409).body(new ApiResponse<>(10005, order.lastSyncError, order));
        }
        return ResponseEntity.status(order.pendingTarget == null ? 200 : 202).body(ApiResponse.success(order));
    }
}
