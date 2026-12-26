package com.fudan.reservation.security;

import com.fudan.reservation.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.*;
import org.springframework.web.method.HandlerMethod;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ManagementAuthorizationTest {
    public static class Unclassified {public void mutation() {}}
    @Test void anUnclassifiedManagementHandlerFailsClosed() throws Exception {
        ManagementAccess access=mock(ManagementAccess.class);
        ManagementAuthorizationInterceptor interceptor=new ManagementAuthorizationInterceptor(access);
        assertThrows(BusinessException.class,()->interceptor.preHandle(new MockHttpServletRequest(),new MockHttpServletResponse(),new HandlerMethod(new Unclassified(),"mutation")));
        verifyNoInteractions(access);
    }
    @ManagementPermission("resource.read") public static class Classified {
        @ManagementPermission("resource.manage") public void mutation() {}
        public void read() {}
    }
    @Test void aWriteHandlerUsesItsOwnPermissionInsteadOfTheReadDefault() throws Exception {
        ManagementAccess access=mock(ManagementAccess.class);ManagementAuthorizationInterceptor interceptor=new ManagementAuthorizationInterceptor(access);
        interceptor.preHandle(new MockHttpServletRequest(),new MockHttpServletResponse(),new HandlerMethod(new Classified(),"mutation"));
        verify(access).require("resource.manage");verify(access,never()).require("resource.read");
    }
}
