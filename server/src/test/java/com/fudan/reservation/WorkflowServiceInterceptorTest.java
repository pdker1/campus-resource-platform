package com.fudan.reservation;

import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import com.fudan.reservation.security.WorkflowServiceInterceptor;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import static org.junit.jupiter.api.Assertions.*;

class WorkflowServiceInterceptorTest {
    @Test void missingConfigurationFailsClosedBeforeLookingAtUserCredentials() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer ordinary-user-token");
        request.addHeader("X-Service-Token", "");
        BusinessException failure = assertThrows(BusinessException.class,
                () -> new WorkflowServiceInterceptor("").preHandle(request, new MockHttpServletResponse(), null));
        assertEquals(ErrorCode.SERVICE_UNAVAILABLE, failure.getErrorCode());
    }

    @Test void userBearerAndWrongServiceTokensCannotAuthenticateTheService() {
        WorkflowServiceInterceptor interceptor = new WorkflowServiceInterceptor("fixture-service-secret");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer ordinary-user-token");
        assertEquals(ErrorCode.NOT_AUTHENTICATED, assertThrows(BusinessException.class,
                () -> interceptor.preHandle(request, new MockHttpServletResponse(), null)).getErrorCode());
        request.addHeader("X-Service-Token", "wrong-token");
        assertEquals(ErrorCode.NOT_AUTHENTICATED, assertThrows(BusinessException.class,
                () -> interceptor.preHandle(request, new MockHttpServletResponse(), null)).getErrorCode());
        MockHttpServletRequest valid = new MockHttpServletRequest();
        valid.addHeader("X-Service-Token", "fixture-service-secret");
        assertTrue(interceptor.preHandle(valid, new MockHttpServletResponse(), null));
    }
}
