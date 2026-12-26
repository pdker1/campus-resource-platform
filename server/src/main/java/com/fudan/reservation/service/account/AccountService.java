package com.fudan.reservation.service.account;

import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.vo.account.*;

public interface AccountService {
    SessionView login(LoginInput input);
    IdentityView me();
    void logout();
    PasswordResult changePassword(PasswordChangeInput input);
    void sendRecoveryCode(AccountInput input);
    PasswordResult resetPassword(RecoveryInput input);
}
