package com.fudan.reservation.exception;

import cn.dev33.satoken.exception.NotLoginException;
import cn.dev33.satoken.exception.NotPermissionException;
import cn.dev33.satoken.exception.NotRoleException;
import com.fudan.reservation.common.ApiResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.NoHandlerFoundException;

import javax.servlet.http.HttpServletRequest;
import javax.validation.ConstraintViolationException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger LOG = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(org.springframework.dao.DataAccessException.class)
    public ResponseEntity<ApiResponse<Object>> storageUnavailable(org.springframework.dao.DataAccessException exception, HttpServletRequest request) {
        boolean write = !"GET".equals(request.getMethod()) && !"HEAD".equals(request.getMethod());
        return response(ErrorCode.SERVICE_UNAVAILABLE, write ? Collections.singletonMap("resultUncertain", true) : null);
    }

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<ApiResponse<Object>> business(BusinessException exception) {
        ErrorCode error = exception.getErrorCode();
        return ResponseEntity.status(error.getStatus()).body(
                ApiResponse.failure(error.getCode(), exception.getMessage(), exception.getData()));
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, BindException.class})
    public ResponseEntity<ApiResponse<Object>> binding(BindException exception) {
        List<Map<String, String>> fields = exception.getBindingResult().getFieldErrors().stream().map(field -> {
            Map<String, String> item = new LinkedHashMap<>();
            item.put("field", field.getField());
            item.put("message", field.getDefaultMessage());
            return item;
        }).collect(Collectors.toList());
        return response(ErrorCode.INVALID_PARAMETER, Collections.singletonMap("fieldErrors", fields));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class,
            ConstraintViolationException.class})
    public ResponseEntity<ApiResponse<Object>> invalid(Exception exception) {
        return response(ErrorCode.INVALID_PARAMETER, null);
    }

    @ExceptionHandler(NotLoginException.class)
    public ResponseEntity<ApiResponse<Object>> unauthenticated() {
        return response(ErrorCode.NOT_AUTHENTICATED, null);
    }

    @ExceptionHandler({NotRoleException.class, NotPermissionException.class})
    public ResponseEntity<ApiResponse<Object>> forbidden() {
        return response(ErrorCode.FORBIDDEN, null);
    }

    @ExceptionHandler(NoHandlerFoundException.class)
    public ResponseEntity<ApiResponse<Object>> missing() {
        return response(ErrorCode.NOT_FOUND, null);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiResponse<Object>> oversized() {
        return response(ErrorCode.IMPORT_TOO_LARGE, null);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiResponse<Object>> wrongMethod() {
        return ResponseEntity.status(405).body(ApiResponse.failure(10001, "请求方法不支持", null));
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ApiResponse<Object>> wrongMediaType() {
        return ResponseEntity.status(415).body(ApiResponse.failure(10001, "请求内容类型不支持", null));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Object>> unexpected(Exception exception, HttpServletRequest request) {
        // 不输出原始请求、异常消息或绑定值，避免凭据和SQL细节进入通用日志。
        LOG.error("Unhandled request failure: {}", exception.getClass().getSimpleName());
        if (!"GET".equals(request.getMethod()) && !"HEAD".equals(request.getMethod())) {
            return response(ErrorCode.SERVICE_UNAVAILABLE, Collections.singletonMap("resultUncertain", true));
        }
        return response(ErrorCode.EXECUTION_FAILED, null);
    }

    private ResponseEntity<ApiResponse<Object>> response(ErrorCode error, Object data) {
        return ResponseEntity.status(error.getStatus()).body(
                ApiResponse.failure(error.getCode(), error.getMessage(), data));
    }
}
