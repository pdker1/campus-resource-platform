package com.fudan.reservation.interceptor;

import cn.dev33.satoken.stp.StpUtil;
import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import com.fudan.reservation.security.AccountAccessVerifier;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

@Component
public class AuthenticationBoundaryInterceptor implements HandlerInterceptor {
    private final ObjectProvider<AccountAccessVerifier> verifier;

    public AuthenticationBoundaryInterceptor(ObjectProvider<AccountAccessVerifier> verifier) {
        this.verifier = verifier;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod)) { return true; }
        StpUtil.checkLogin();
        AccountAccessVerifier accountVerifier = verifier.getIfAvailable();
        if (accountVerifier == null) {
            // 不能仅凭Sa-Token存在便绕过设计要求的数据库版本及资格核验。
            throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE, "账号访问校验尚未接入", null);
        }
        accountVerifier.verify(request);
        return true;
    }
}
