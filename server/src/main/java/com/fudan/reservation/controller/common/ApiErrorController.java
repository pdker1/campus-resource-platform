package com.fudan.reservation.controller.common;

import com.fudan.reservation.common.ApiResponse;
import org.springframework.boot.web.servlet.error.ErrorController;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.RequestDispatcher;
import javax.servlet.http.HttpServletRequest;

@RestController
public class ApiErrorController implements ErrorController {
    @RequestMapping("/error")
    public ResponseEntity<ApiResponse<Object>> error(HttpServletRequest request) {
        Object attribute = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        int status = attribute instanceof Integer ? (Integer) attribute : 500;
        if (status == 404) {
            return ResponseEntity.status(404).body(ApiResponse.failure(10004, "请求的资源不存在", null));
        }
        if (status >= 500) {
            return ResponseEntity.status(503).body(ApiResponse.failure(10007, "服务暂时不可用", null));
        }
        return ResponseEntity.status(status).body(ApiResponse.failure(10001, "请求无法处理", null));
    }
}
