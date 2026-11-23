package com.fudan.reservation.security;

import com.fudan.reservation.vo.account.IdentityView;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.util.*;

/** No token-side grant cache: role and room changes are visible on the next authenticated request. */
@Component
public class AccessGrantResolver {
    private final JdbcTemplate jdbc;
    public AccessGrantResolver(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public Map<String,Scope> grants(long account) {
        Map<String,Scope> grants=new LinkedHashMap<>();
        // A single statement reads grants and their rooms from one database snapshot. Separate room
        // and role reads could combine an old room assignment with a newly granted write capability.
        jdbc.query("SELECT r.code,r.scope_type,p.permission_key,CAST(room.room_id AS CHAR) room_id FROM management_account_role a JOIN management_role r ON r.id=a.role_id LEFT JOIN management_role_permission p ON p.role_id=r.id JOIN login_account u ON u.id=a.account_id AND u.account_type='ADMIN' LEFT JOIN management_account_room room ON room.account_id=a.account_id AND ((r.scope_type='ASSIGNED_ROOMS' AND p.permission_key IN ('resource.read','resource.manage','reservation.read','repair.read','repair.process','repair.work','classroom.review')) OR r.code='SYSTEM_ADMIN') WHERE a.account_id=? ORDER BY r.id,p.permission_key,room.room_id", row->{
            boolean system="SYSTEM_ADMIN".equals(row.getString("code"));
            Collection<String> keys=system?PermissionCatalog.SYSTEM_IMPLICIT:Collections.singleton(row.getString("permission_key"));
            for(String key:keys) {
                if(!PermissionCatalog.LABELS.containsKey(key) || !system && PermissionCatalog.RESERVED.contains(key))continue;
                if("repair.work".equals(key) && !"ASSIGNED_ROOMS".equals(row.getString("scope_type")))continue;
                Scope scope=grants.computeIfAbsent(key, ignored->new Scope());
                // Initial M2 review always needs an explicit room assignment, including SYSTEM_ADMIN.
                boolean global=!"classroom.review".equals(key) && !"repair.work".equals(key) && (!PermissionCatalog.ROOM_SCOPED.contains(key) || "ALL_ROOMS".equals(row.getString("scope_type")));
                scope.allRooms|=global;
                String room=row.getString("room_id");
                if(!global && room!=null)scope.roomIds.add(room);
            }
        },account);
        return grants;
    }
    public IdentityView enrich(IdentityView identity) {
        Map<String,Scope> grants="ADMIN".equals(identity.getAccountType())?grants(Long.parseLong(identity.getAccountId())):Collections.emptyMap();
        identity.setClassroomApplicationEligible(jdbc.queryForObject("SELECT COUNT(*) FROM classroom_applicant WHERE account_id=? AND eligible=1",Long.class,Long.parseLong(identity.getAccountId()))>0);
        identity.setPermissions(new ArrayList<>(grants.keySet()));identity.setPermissionScopes(grants);return identity;
    }
    public static class Scope {
        public boolean allRooms;
        public Set<String> roomIds=new LinkedHashSet<>();
        public boolean allows(long room) { return allRooms || roomIds.contains(Long.toString(room)); }
    }
}
