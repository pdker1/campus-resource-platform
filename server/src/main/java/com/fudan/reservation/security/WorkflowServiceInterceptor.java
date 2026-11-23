package com.fudan.reservation.security;

import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@Component
public class WorkflowServiceInterceptor implements HandlerInterceptor {
    private final String serviceToken;

    public WorkflowServiceInterceptor(@Value("${reservation.workflow-service-token:}") String serviceToken) {
        this.serviceToken = serviceToken;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (serviceToken.trim().isEmpty()) {
            throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE, "维修服务写回凭据尚未配置", null);
        }
        String provided = request.getHeader("X-Service-Token");
        if (provided == null || !MessageDigest.isEqual(serviceToken.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8))) {
            throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        }
        return true;
    }
}
