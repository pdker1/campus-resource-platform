package com.fudan.reservation.security;

import javax.servlet.http.HttpServletRequest;

/** 账号模块接入点：须核对逐Token凭据版本、资格、身份及必要访问限制。 */
public interface AccountAccessVerifier {
    void verify(HttpServletRequest request);
}
