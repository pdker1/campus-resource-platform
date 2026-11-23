package com.fudan.reservation.security;

import java.lang.annotation.*;

/** Every management handler must declare a capability; missing declarations deny access. */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.METHOD, ElementType.TYPE})
public @interface ManagementPermission { String value(); }
