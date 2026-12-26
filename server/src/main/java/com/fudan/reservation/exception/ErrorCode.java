package com.fudan.reservation.exception;

import org.springframework.http.HttpStatus;

public enum ErrorCode {
    INVALID_PARAMETER(10001, HttpStatus.BAD_REQUEST, "参数校验失败"),
    NOT_AUTHENTICATED(10002, HttpStatus.UNAUTHORIZED, "请重新登录"),
    FORBIDDEN(10003, HttpStatus.FORBIDDEN, "无权执行此操作"),
    NOT_FOUND(10004, HttpStatus.NOT_FOUND, "请求的资源不存在"),
    CONFLICT(10005, HttpStatus.CONFLICT, "当前状态不允许此操作"),
    RATE_LIMITED(10006, HttpStatus.TOO_MANY_REQUESTS, "请稍后重试"),
    SERVICE_UNAVAILABLE(10007, HttpStatus.SERVICE_UNAVAILABLE, "服务暂时不可用"),
    EXECUTION_FAILED(10008, HttpStatus.INTERNAL_SERVER_ERROR, "操作未完成"),
    IMPORT_TOO_LARGE(11007, HttpStatus.PAYLOAD_TOO_LARGE, "导入内容超过容量限制"),
    INVALID_CREDENTIALS(11001, HttpStatus.UNAUTHORIZED, "账号或密码不正确"),
    QUALIFICATION_DISABLED(11002, HttpStatus.FORBIDDEN, "学生资格已停用"),
    INVALID_RECOVERY_CODE(11004, HttpStatus.BAD_REQUEST, "邮箱验证码错误、过期或已使用"),
    SEAT_CONFLICT(12001, HttpStatus.CONFLICT, "座位号或行列位置与未注销座位重复"),
    POLICY_CONFLICT(12002, HttpStatus.CONFLICT, "新开放时间排除了未结束预约，无法保存"),
    RESOURCE_ARCHIVED(12003, HttpStatus.CONFLICT, "资源已注销，不能继续修改或登记座位"),
    RESOURCE_MAINTENANCE(12004, HttpStatus.CONFLICT, "该空间正在维修，暂不可预约或签到"),
    DUPLICATE_STUDENT(11005, HttpStatus.CONFLICT, "学号已存在或文件内重复"),
    INVALID_CSV(11006, HttpStatus.BAD_REQUEST, "CSV内容不符合要求，整批未导入"),
    PASSWORD_CHANGE_REQUIRED(11003, HttpStatus.FORBIDDEN, "请先修改初始或重置密码"),
    SEAT_OCCUPIED(13001, HttpStatus.CONFLICT, "所选座位时段已被占用"),
    STUDENT_OVERLAP(13002, HttpStatus.CONFLICT, "本人已有时间重叠预约"),
    INVALID_INTERVAL(13004, HttpStatus.CONFLICT, "日期、时段或开放安排已失效"),
    SUSPENDED(13005, HttpStatus.FORBIDDEN, "当前处于违约停约，不能新增预约"),
    CANCELLATION_CLOSED(13006, HttpStatus.CONFLICT, "预约开始后不能主动取消"),
    SIGN_IN_CLOSED(13007, HttpStatus.CONFLICT, "当前不能签到，请核对窗口与教室开放状态"),
    INVALID_ROOM_CODE(13008, HttpStatus.BAD_REQUEST, "当前教室签到码错误"),
    RESERVATION_DURATION_EXCEEDED(13009, HttpStatus.CONFLICT, "单笔预约超过当前时长上限"),
    CLASSROOM_PERSONAL_CONFLICT(14001,HttpStatus.CONFLICT,"目标时段已有个人预约，整室申请不能生效"),
    CLASSROOM_OCCUPIED(14002,HttpStatus.CONFLICT,"目标时段已有整室占用"),
    CLASSROOM_DEADLINE(14003,HttpStatus.CONFLICT,"已过整室审批截止，不能首次生效"),
    CLASSROOM_NOT_AVAILABLE(14004,HttpStatus.CONFLICT,"教室当前不可整室借用"),
    CLASSROOM_ELIGIBILITY(14005,HttpStatus.FORBIDDEN,"未获整室申请资格"),
    CLASSROOM_INTERVAL(14006,HttpStatus.CONFLICT,"整室申请时段或日期不符合规则"),
    CLASSROOM_CAPACITY(14007,HttpStatus.CONFLICT,"申请人数超过教室当前登记座位数");

    private final int code;
    private final HttpStatus status;
    private final String message;

    ErrorCode(int code, HttpStatus status, String message) {
        this.code = code;
        this.status = status;
        this.message = message;
    }

    public int getCode() { return code; }
    public HttpStatus getStatus() { return status; }
    public String getMessage() { return message; }
}
