package com.fudan.reservation.service.account.impl;

import cn.dev33.satoken.stp.StpUtil;
import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.mapper.notification.MockEmailMapper;
import com.fudan.reservation.security.*;
import com.fudan.reservation.service.account.AccountService;
import com.fudan.reservation.util.Digests;
import com.fudan.reservation.vo.account.*;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

@Service
public class AccountServiceImpl implements AccountService {
    private final AccountMapper accounts;
    private final MockEmailMapper emails;
    private final OperationLogMapper audit;
    private final PasswordHasher passwords;
    private final RedisSecurityStore security;
    private final AccountSessionManager sessions;
    private final TransactionTemplate transactions;
    private final SecureRandom random = new SecureRandom();
    private final String dummyHash;

    public AccountServiceImpl(AccountMapper accounts, MockEmailMapper emails, OperationLogMapper audit,
                              PasswordHasher passwords, RedisSecurityStore security, AccountSessionManager sessions,
                              PlatformTransactionManager manager) {
        this.accounts=accounts; this.emails=emails; this.audit=audit; this.passwords=passwords;
        this.security=security; this.sessions=sessions; this.transactions=new TransactionTemplate(manager);
        this.dummyHash=passwords.hash(UUID.randomUUID().toString());
    }
    @Override public SessionView login(LoginInput input) {
        checkRate(input.getAccountType(), input.getLoginName(), "CHECK");
        LoginAccount found = accounts.find(input.getAccountType(), input.getLoginName());
        if (found == null) {
            passwords.matches(input.getPassword(), dummyHash);
            badCredentials(input); return null;
        }
        return transactions.execute(status -> {
            LoginAccount account = accounts.lock(found.getId());
            checkRate(input.getAccountType(), input.getLoginName(), "CHECK");
            if (!passwords.matches(input.getPassword(), account.getPasswordHash())) badCredentials(input);
            IdentityView identity = accounts.identity(account.getId());
            sessions.checkQualification(identity);
            security.rate(input.getAccountType(), input.getLoginName(), "CLEAR");
            return sessions.create(account, identity);
        });
    }
    private void badCredentials(LoginInput input) {
        checkRate(input.getAccountType(), input.getLoginName(), "FAIL");
        throw new BusinessException(ErrorCode.INVALID_CREDENTIALS);
    }
    private void checkRate(String type, String name, String action) {
        long seconds = security.rate(type, name, action);
        if (seconds > 0) throw cooldown(seconds);
    }
    private BusinessException cooldown(long seconds) {
        return new BusinessException(ErrorCode.RATE_LIMITED, "操作过于频繁，请稍后重试",
                Collections.singletonMap("retryAfterSeconds", seconds));
    }
    @Override public IdentityView me() { return sessions.identity(sessions.currentAccount().getId()); }
    @Override public void logout() { sessions.logout(); }

    @Override public PasswordResult changePassword(PasswordChangeInput input) {
        validateNewPassword(input.getNewPassword(), input.getConfirmPassword());
        LoginAccount current = sessions.currentAccount();
        String token = StpUtil.getTokenValue();
        String hash = passwords.hash(input.getNewPassword());
        try {
            transactions.execute(status -> {
                LoginAccount locked = accounts.lock(current.getId());
                if (!locked.getCredentialVersion().equals(current.getCredentialVersion())) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
                sessions.checkQualification(accounts.identity(locked.getId()));
                // 锁内再次核对原Token，避免退出后继续续接。
                if (!locked.getCredentialVersion().toString().equals(security.binding(token).get("version"))) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
                if (!passwords.matches(input.getCurrentPassword(), locked.getPasswordHash())) throw field("currentPassword", "当前密码不正确");
                try { requireUpdate(accounts.changePassword(locked.getId(), hash, locked.getCredentialVersion())); }
                catch (DataAccessException failure) { throw new BusinessException(ErrorCode.EXECUTION_FAILED); }
                return null;
            });
        } catch (BusinessException rejected) { throw rejected; }
        catch (RuntimeException unclear) {
            // 独立随机盐产生的完整散列与准确版本共同归属本次写入，不能只看版本增加。
            if (!passwordCommitted(current.getId(), current.getCredentialVersion()+1, hash)) throw uncertain(false);
        }
        boolean continued = sessions.advance(token, current.getId(), current.getCredentialVersion(), current.getCredentialVersion()+1);
        return result(!continued);
    }
    private boolean passwordCommitted(long id, long version, String hash) {
        try { LoginAccount actual=accounts.selectById(id); return actual != null && actual.getCredentialVersion()==version && hash.equals(actual.getPasswordHash()); }
        catch (RuntimeException unavailable) { return false; }
    }
    @Override public void sendRecoveryCode(AccountInput input) {
        LoginAccount account = accounts.find(input.getAccountType(), input.getLoginName());
        if (account == null) return;
        String instance = UUID.randomUUID().toString();
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1000000));
        try {
            transactions.execute(status -> {
                LoginAccount locked = accounts.lock(account.getId());
                resolvePending(locked.getId());
                long prepared = security.recovery(locked.getId(), "PREPARE", instance, Digests.hex(code));
                if (prepared > 0) throw cooldown(prepared);
                if (prepared < 0) throw uncertain(false);
                try { emails.insertRecovery(locked.getId(), locked.getEmail(),
                        "您的密码找回验证码为："+code+"。验证码生效后5分钟内有效，请勿向他人透露。", mailEvent(instance), Instant.now()); }
                catch (DataAccessException failure) { throw new BusinessException(ErrorCode.EXECUTION_FAILED); }
                return null;
            });
        } catch (BusinessException known) {
            if (known.getErrorCode()==ErrorCode.EXECUTION_FAILED) {
                try { security.recovery(account.getId(), "ABORT", instance, ""); } catch (RuntimeException ignored) { /* 下次账号锁内核实。 */ }
            }
            throw known;
        } catch (RuntimeException unclear) { throw uncertain(false); }
        // 在同一账号锁内切换，防止提交之后被并发重发/消费插入。
        try { transactions.execute(status -> { accounts.lock(account.getId()); resolvePending(account.getId()); return null; }); }
        catch (RuntimeException unclear) { throw uncertain(false); }
    }
    private byte[] mailEvent(String instance) { return Digests.sha256("PASSWORD_RECOVERY:"+instance); }
    private void resolvePending(long id) {
        String pending = security.pending(id);
        if (pending == null) return;
        if (emails.eventExists(mailEvent(pending)) > 0) {
            if (security.recovery(id, "ACTIVATE", pending, "") != 1) throw uncertain(false);
        } else security.recovery(id, "ABORT", pending, "");
    }
    @Override public PasswordResult resetPassword(RecoveryInput input) {
        validateNewPassword(input.getNewPassword(), input.getConfirmPassword());
        LoginAccount found = accounts.find(input.getAccountType(), input.getLoginName());
        if (found == null) throw new BusinessException(ErrorCode.INVALID_RECOVERY_CODE);
        String hash=passwords.hash(input.getNewPassword());
        byte[] event=Digests.sha256("EMAIL_RESET_PASSWORD:"+UUID.randomUUID());
        boolean[] consumed={false};
        try {
            transactions.execute(status -> {
                LoginAccount locked = accounts.lock(found.getId());
                resolvePending(locked.getId());
                if (security.recovery(locked.getId(), "CONSUME", Digests.hex(input.getCode()), "") != 1) throw new BusinessException(ErrorCode.INVALID_RECOVERY_CODE);
                consumed[0]=true;
                try {
                    requireUpdate(accounts.changePassword(locked.getId(),hash,locked.getCredentialVersion()));
                    audit.insertEmailReset(locked.getId(),locked.getLoginName(),event,Instant.now());
                } catch (DataAccessException failure) {
                    throw new BusinessException(ErrorCode.EXECUTION_FAILED,"密码未修改，本次验证码已使用，请重新申请",
                            Collections.singletonMap("codeConsumed",true));
                }
                return null;
            });
        } catch (BusinessException known) { throw known; }
        catch (RuntimeException unclear) {
            try { if (audit.eventExists(event)>0) return result(true); } catch (RuntimeException ignored) { /* 保留结果不明。 */ }
            throw uncertain(consumed[0]);
        }
        // 不升级或重建任何旧Token；数据库版本核验使全部旧登录立即失效。
        return result(true);
    }
    private void requireUpdate(int count) { if (count != 1) throw new BusinessException(ErrorCode.CONFLICT); }
    private PasswordResult result(boolean loginRequired) {
        PasswordResult result=new PasswordResult(); result.setPasswordChanged(true); result.setLoginRequired(loginRequired); return result;
    }
    private BusinessException uncertain(boolean consumed) {
        Map<String,Object> data=new LinkedHashMap<>(); data.put("resultUncertain",true);
        if (consumed) data.put("codeConsumed",true);
        return new BusinessException(ErrorCode.SERVICE_UNAVAILABLE,"操作结果尚未确认，请先核对，不要重复提交",data);
    }
    private void validateNewPassword(String password, String confirmation) {
        if (!password.matches("(?s).*[A-Za-z].*") || !password.matches("(?s).*[0-9].*")) throw field("newPassword","新密码须同时包含英文字母和数字");
        if (!password.equals(confirmation)) throw field("confirmPassword","两次新密码不一致");
    }
    private BusinessException field(String name, String message) {
        Map<String,String> error=new LinkedHashMap<>(); error.put("field",name); error.put("message",message);
        return new BusinessException(ErrorCode.INVALID_PARAMETER,"参数校验失败",Collections.singletonMap("fieldErrors",Collections.singletonList(error)));
    }
}
