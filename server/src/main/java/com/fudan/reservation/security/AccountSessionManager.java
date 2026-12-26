package com.fudan.reservation.security;

import cn.dev33.satoken.stp.StpUtil;
import cn.dev33.satoken.stp.parameter.SaLoginParameter;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.account.SessionView;
import org.springframework.stereotype.Component;
import javax.servlet.http.HttpServletRequest;
import java.util.Map;

@Component
public class AccountSessionManager implements AccountAccessVerifier {
    private final AccountMapper accounts;
    private final RedisSecurityStore store;
    private final AccessGrantResolver grants;
    public AccountSessionManager(AccountMapper accounts, RedisSecurityStore store, AccessGrantResolver grants) { this.accounts = accounts; this.store = store; this.grants=grants; }
    public IdentityView identity(long id) { return grants.enrich(accounts.identity(id)); }

    public SessionView create(LoginAccount account, IdentityView identity) {
        long expiry = System.currentTimeMillis() + 28800000L;
        String token = StpUtil.createLoginSession(account.getId().toString(),
                new SaLoginParameter().setTimeout(28800).setIsShare(false).setIsWriteHeader(false));
        try { store.bind(token, account.getId(), account.getCredentialVersion(), expiry); }
        catch (RuntimeException failure) {
            try { StpUtil.logoutByTokenValue(token); } catch (RuntimeException ignored) { /* 没有版本绑定不能访问。 */ }
            throw failure;
        }
        SessionView session = new SessionView();
        session.setToken(token); session.setTokenType("Bearer"); session.setIdentity(grants.enrich(identity)); return session;
    }
    public LoginAccount currentAccount() {
        String token = StpUtil.getTokenValue();
        Object loginId = token == null ? null : StpUtil.getLoginIdByToken(token);
        if (loginId == null) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        Map<Object, Object> binding = store.binding(token);
        if (!loginId.toString().equals(binding.get("accountId"))) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        LoginAccount account = accounts.selectById(loginId.toString());
        if (account == null) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        IdentityView identity = accounts.identity(account.getId());
        checkQualification(identity);
        if (!account.getCredentialVersion().toString().equals(binding.get("version"))) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        return account;
    }
    public void checkQualification(IdentityView identity) {
        if (identity == null) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        if ("STUDENT".equals(identity.getAccountType())) {
            if (identity.getStudentId() == null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
            if (!"ENABLED".equals(identity.getQualificationStatus())) throw new BusinessException(ErrorCode.QUALIFICATION_DISABLED);
        }
    }
    @Override public void verify(HttpServletRequest request) {
        LoginAccount account = currentAccount();
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.startsWith("/api/v1/admin/") && !"ADMIN".equals(account.getAccountType())
                || path.startsWith("/api/v1/student/") && !"STUDENT".equals(account.getAccountType())) {
            throw new BusinessException(ErrorCode.FORBIDDEN);
        }
    }
    public boolean advance(String token, long id, long oldVersion, long newVersion) {
        try { return store.advance(token, id, oldVersion, newVersion); }
        catch (RuntimeException unavailable) { return false; }
    }
    public void logout() {
        String token = StpUtil.getTokenValue();
        if (token == null || token.isEmpty()) return;
        // 先删除独立版本绑定，和改密Lua续接形成原子先后关系；禁止退出后重建。
        store.removeBinding(token);
        StpUtil.logoutByTokenValue(token);
    }
}
