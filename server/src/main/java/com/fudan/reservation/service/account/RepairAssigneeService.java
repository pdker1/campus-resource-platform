package com.fudan.reservation.service.account;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.resource.RoomMapper;
import com.fudan.reservation.security.ManagementAccess;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.account.RepairAssigneeView;
import com.fudan.reservation.vo.resource.RoomView;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
public class RepairAssigneeService {
    private final JdbcTemplate jdbc;private final ManagementAccess access;private final RoomMapper rooms;
    // EXISTS keeps one account once even when multiple explicit execution roles match.
    private static final String ELIGIBLE=" FROM login_account a WHERE a.account_type='ADMIN' AND EXISTS ("
            +"SELECT 1 FROM management_account_role ar JOIN management_role r ON r.id=ar.role_id "
            +"JOIN management_role_permission p ON p.role_id=r.id AND p.permission_key='repair.work' "
            +"JOIN management_account_room scope ON scope.account_id=ar.account_id AND scope.room_id=? "
            +"WHERE ar.account_id=a.id AND r.code<>'SYSTEM_ADMIN' AND r.scope_type='ASSIGNED_ROOMS')";
    public RepairAssigneeService(JdbcTemplate jdbc,ManagementAccess access,RoomMapper rooms) {this.jdbc=jdbc;this.access=access;this.rooms=rooms;}
    public PageResult<RepairAssigneeView> list(String roomId,PageQuery page,String keyword) {
        long room=requireCoordinator(roomId);String filter=ELIGIBLE;List<Object> args=new ArrayList<>();args.add(room);
        if(keyword!=null && keyword.codePointCount(0,keyword.length())>100)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        if(keyword!=null && !keyword.isEmpty()) {filter+=" AND a.login_name LIKE ? ESCAPE '!'";args.add("%"+keyword.replace("!","!!").replace("%","!%").replace("_","!_")+"%");}
        long total=jdbc.queryForObject("SELECT COUNT(*)"+filter,Long.class,args.toArray());args.add(page.getPageSize());args.add(((long)page.getPageNo()-1)*page.getPageSize());
        List<RepairAssigneeView> values=jdbc.query("SELECT a.id,a.login_name"+filter+" ORDER BY a.id LIMIT ? OFFSET ?",(r,n)->new RepairAssigneeView(r.getString("id"),r.getString("login_name")),args.toArray());
        return new PageResult<>(values,total,page.getPageNo(),page.getPageSize());
    }
    public RepairAssigneeView current(String roomId,String accountId) {
        long room=requireCoordinator(roomId);Long account=Identifiers.optional(accountId);if(account==null)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        List<RepairAssigneeView> values=jdbc.query("SELECT a.id,a.login_name"+ELIGIBLE+" AND a.id=?",(r,n)->new RepairAssigneeView(r.getString("id"),r.getString("login_name")),room,account);
        // Deliberately do not disclose whether an unavailable account exists elsewhere.
        if(values.isEmpty())throw new BusinessException(ErrorCode.NOT_FOUND);return values.get(0);
    }
    private long requireCoordinator(String rawRoom) {
        Long room=Identifiers.optional(rawRoom);if(room==null)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        access.requireRoom("repair.process",room);RoomView resource=rooms.view(room);
        if(resource==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        if("ARCHIVED".equals(resource.getResourceStatus()))throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
        return room;
    }
}
