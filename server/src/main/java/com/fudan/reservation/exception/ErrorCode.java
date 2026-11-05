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
    DUPLICATE_STUDENT(11005, HttpStatus.CONFLICT, "学号已存在或文件内重复"),
    INVALID_CSV(11006, HttpStatus.BAD_REQUEST, "CSV内容不符合要求，整批未导入");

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
