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
    IMPORT_TOO_LARGE(11007, HttpStatus.PAYLOAD_TOO_LARGE, "导入内容超过容量限制");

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
