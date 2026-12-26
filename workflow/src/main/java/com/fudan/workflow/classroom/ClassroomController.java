package com.fudan.workflow.classroom;

import com.fudan.workflow.ApiResponse;
import com.fudan.workflow.M1Client;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@RequestMapping("/api/v1/workflow/classroom-applications")
public class ClassroomController {
    private final ClassroomService service;
    private final M1Client m1;
    public ClassroomController(ClassroomService service,M1Client m1){this.service=service;this.m1=m1;}
    @PostMapping public ResponseEntity<ApiResponse<ClassroomApplication>> create(
            @RequestHeader(value="Authorization",required=false)String authorization,
            @RequestHeader(value="Idempotency-Key",required=false)String key,@Valid @RequestBody CreateClassroomInput input) {
        return ResponseEntity.status(201).body(ApiResponse.success(service.create(input,key,m1.identity(authorization),authorization)));
    }
    @GetMapping public ApiResponse<ClassroomPage> list(@RequestHeader(value="Authorization",required=false)String authorization,
            @RequestParam(defaultValue="mine")String scope,@RequestParam(defaultValue="1")int pageNo,@RequestParam(defaultValue="20")int pageSize) {
        return ApiResponse.success(service.list(m1.identity(authorization),scope,pageNo,pageSize));
    }
    @GetMapping("/{id}")public ApiResponse<ClassroomApplication> detail(@PathVariable String id,@RequestHeader(value="Authorization",required=false)String authorization) {
        return ApiResponse.success(service.detail(id,m1.identity(authorization)));
    }
    @PostMapping("/{id}/initial-approval")public ResponseEntity<ApiResponse<ClassroomApplication>> initial(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false)String authorization,@RequestBody(required=false)ClassroomReviewInput input) {
        return result(service.initialApproval(id,input==null?null:input.comment,m1.identity(authorization),authorization));
    }
    @PostMapping("/{id}/final-approval")public ResponseEntity<ApiResponse<ClassroomApplication>> approval(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false)String authorization,@RequestBody(required=false)ClassroomReviewInput input) {
        return result(service.finalApproval(id,input==null?null:input.comment,m1.identity(authorization),authorization));
    }
    @PostMapping("/{id}/rejection")public ResponseEntity<ApiResponse<ClassroomApplication>> reject(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false)String authorization,@RequestBody(required=false)ClassroomReviewInput input) {
        return result(service.reject(id,input==null?null:input.comment,m1.identity(authorization),authorization));
    }
    @PostMapping("/{id}/withdrawal")public ResponseEntity<ApiResponse<ClassroomApplication>> withdraw(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false)String authorization) {
        return result(service.withdraw(id,m1.identity(authorization)));
    }
    @PostMapping("/{id}/sync")public ResponseEntity<ApiResponse<ClassroomApplication>> sync(@PathVariable String id,
            @RequestHeader(value="Authorization",required=false)String authorization) {
        return result(service.sync(id,m1.identity(authorization)));
    }
    private ResponseEntity<ApiResponse<ClassroomApplication>> result(ClassroomApplication a) {
        if(a.pendingTarget!=null)return ResponseEntity.status(202).body(ApiResponse.success(a));
        if("REJECTED".equals(a.status)||"EXPIRED".equals(a.status))return ResponseEntity.status(409).body(new ApiResponse<>(10005,
                "EXPIRED".equals(a.status)?"申请已超时，未取得整室占用":"申请未通过，请核对处理结果",a));
        return ResponseEntity.ok(ApiResponse.success(a));
    }
}
