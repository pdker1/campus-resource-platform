package com.fudan.reservation.controller.account;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.service.account.AccountService;
import com.fudan.reservation.vo.account.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AccountService accounts;
    public AuthController(AccountService accounts) { this.accounts=accounts; }
    @PostMapping("/sessions") public ApiResponse<SessionView> login(@Valid @RequestBody LoginInput input) { return ApiResponse.success(accounts.login(input)); }
    @DeleteMapping("/sessions/current") public ApiResponse<Void> logout() { accounts.logout(); return ApiResponse.success(null); }
    @GetMapping("/me") public ApiResponse<IdentityView> me() { return ApiResponse.success(accounts.me()); }
    @PostMapping("/password-changes") public ApiResponse<PasswordResult> change(@Valid @RequestBody PasswordChangeInput input) {
        PasswordResult result=accounts.changePassword(input);
        return ApiResponse.success(result.getLoginRequired()?"密码已修改，请重新登录":"密码已修改",result);
    }
    @PostMapping("/password-recovery-codes") public ApiResponse<Void> recovery(@Valid @RequestBody AccountInput input) {
        accounts.sendRecoveryCode(input); return ApiResponse.success("如账号存在，验证码已模拟发送至登记邮箱",null);
    }
    @PostMapping("/password-resets") public ApiResponse<PasswordResult> reset(@Valid @RequestBody RecoveryInput input) {
        return ApiResponse.success(accounts.resetPassword(input));
    }
}
