package com.fudan.reservation.validation;

import com.fudan.reservation.exception.*;
import java.util.*;

public final class PasswordRules {
    private PasswordRules() {}
    public static void requireNew(String password,String field) {
        int length=password==null?0:password.codePointCount(0,password.length());
        if(length<8 || length>64 || !password.matches("(?s).*[A-Za-z].*") || !password.matches("(?s).*[0-9].*")) {
            Map<String,String> error=new LinkedHashMap<>();error.put("field",field);error.put("message","密码须为8—64个字符，同时包含英文字母和数字");
            throw new BusinessException(ErrorCode.INVALID_PARAMETER,"参数校验失败",Collections.singletonMap("fieldErrors",Collections.singletonList(error)));
        }
    }
}
