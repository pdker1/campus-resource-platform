package com.fudan.reservation.security;

import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.*;
import org.springframework.stereotype.Component;
import java.util.*;
import java.util.stream.Collectors;

@Component
public class ManagementAccess {
    private final AccountSessionManager sessions;
    private final AccessGrantResolver resolver;
    public ManagementAccess(AccountSessionManager sessions,AccessGrantResolver resolver) {this.sessions=sessions;this.resolver=resolver;}
    private AccessGrantResolver.Scope scope(String permission) {
        LoginAccount account=sessions.currentAccount();
        if(!"ADMIN".equals(account.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);
        AccessGrantResolver.Scope value=resolver.grants(account.getId()).get(permission);
        if(value==null)throw new BusinessException(ErrorCode.FORBIDDEN);return value;
    }
    public void require(String permission) { scope(permission); }
    public void requireRoom(String permission,long room) {if(!scope(permission).allows(room))throw new BusinessException(ErrorCode.FORBIDDEN);}
    public void requireGlobal(String permission) {if(!scope(permission).allRooms)throw new BusinessException(ErrorCode.FORBIDDEN);}
    /** null means unrestricted, an empty list means no accessible rooms. */
    public List<Long> roomIds(String permission) {
        AccessGrantResolver.Scope value=scope(permission);
        return value.allRooms?null:value.roomIds.stream().map(Long::parseLong).collect(Collectors.toList());
    }
}
