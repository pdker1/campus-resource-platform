package com.fudan.reservation.util;

import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;

public final class Identifiers {
    private Identifiers() {}
    public static Long optional(String value) {
        if (value == null) return null;
        try {
            if (!value.matches("[1-9][0-9]{0,18}")) throw new NumberFormatException();
            return Long.valueOf(value);
        } catch (NumberFormatException failure) { throw new BusinessException(ErrorCode.INVALID_PARAMETER); }
    }
}
