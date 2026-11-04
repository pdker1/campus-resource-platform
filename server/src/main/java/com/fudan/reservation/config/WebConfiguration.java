package com.fudan.reservation.config;

import com.fudan.reservation.interceptor.AuthenticationBoundaryInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfiguration implements WebMvcConfigurer {
    private final AuthenticationBoundaryInterceptor authentication;

    public WebConfiguration(AuthenticationBoundaryInterceptor authentication) {
        this.authentication = authentication;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(authentication).addPathPatterns(
                "/api/v1/student/**", "/api/v1/admin/**", "/api/v1/dictionaries/**",
                "/api/v1/auth/me", "/api/v1/auth/password-changes");
    }
}
