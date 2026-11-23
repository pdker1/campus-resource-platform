package com.fudan.reservation.security;

import com.fudan.reservation.exception.*;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import javax.servlet.http.*;

@Component
public class ManagementAuthorizationInterceptor implements HandlerInterceptor {
    private final ManagementAccess access;
    public ManagementAuthorizationInterceptor(ManagementAccess access) {this.access=access;}
    @Override public boolean preHandle(HttpServletRequest request,HttpServletResponse response,Object handler) {
        if(!(handler instanceof HandlerMethod))return true;
        HandlerMethod method=(HandlerMethod)handler;
        ManagementPermission permission=method.getMethodAnnotation(ManagementPermission.class);
        if(permission==null)permission=method.getBeanType().getAnnotation(ManagementPermission.class);
        if(permission==null)throw new BusinessException(ErrorCode.FORBIDDEN);
        access.require(permission.value());return true;
    }
}
