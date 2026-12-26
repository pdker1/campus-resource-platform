package com.fudan.workflow;

import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.NoHandlerFoundException;
import java.util.Collections;

@RestControllerAdvice
public class WorkflowErrors {
    @ExceptionHandler(WorkflowException.class)
    public ResponseEntity<ApiResponse<Object>> business(WorkflowException error) {
        return ResponseEntity.status(error.status).body(new ApiResponse<>(error.code, error.getMessage(), null));
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class,
            MissingRequestHeaderException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<ApiResponse<Object>> invalid(Exception error) {
        return business(new WorkflowException(400, 10001, "请求参数不正确"));
    }

    @ExceptionHandler(NoHandlerFoundException.class)
    public ResponseEntity<ApiResponse<Object>> missing(Exception error) {
        return business(new WorkflowException(404, 10004, "接口不存在"));
    }

    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<ApiResponse<Object>> storage(DataAccessException error) {
        return business(new WorkflowException(503, 10007, "工作流存储暂不可用，请核对工单后重试"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Object>> unexpected(Exception error) {
        return ResponseEntity.status(503).body(new ApiResponse<>(10007,
                "工作流操作结果未确认，请核对工单状态", Collections.singletonMap("resultUncertain", true)));
    }
}
