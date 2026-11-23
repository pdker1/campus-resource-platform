package com.fudan.reservation.config;

import com.fudan.reservation.interceptor.AuthenticationBoundaryInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfiguration implements WebMvcConfigurer {
    private final AuthenticationBoundaryInterceptor authentication;
    private final com.fudan.reservation.security.ManagementAuthorizationInterceptor management;
    private final com.fudan.reservation.security.WorkflowServiceInterceptor workflow;

    public WebConfiguration(AuthenticationBoundaryInterceptor authentication,
                            com.fudan.reservation.security.WorkflowServiceInterceptor workflow,
                            com.fudan.reservation.security.ManagementAuthorizationInterceptor management) {
        this.management=management;
        this.authentication = authentication;
        this.workflow = workflow;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(workflow).addPathPatterns("/internal/**");
        registry.addInterceptor(authentication).addPathPatterns(
                "/api/v1/student/**", "/api/v1/admin/**", "/api/v1/dictionaries/**",
                "/api/v1/auth/me", "/api/v1/auth/password-changes", "/api/v1/classroom-booking/**");
        registry.addInterceptor(management).addPathPatterns("/api/v1/admin/**");
    }
}
