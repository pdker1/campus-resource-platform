package com.fudan.reservation.service.account;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.account.ManagementInputs.*;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.security.*;
import com.fudan.reservation.util.Digests;
import com.fudan.reservation.validation.PasswordRules;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.util.*;

@Service
public class ManagementAccessService {
    private final JdbcTemplate jdbc;private final ManagementAccess access;private final AccountSessionManager sessions;
    private final AccountMapper accounts;private final PasswordHasher passwords;private final ObjectMapper json;
    public ManagementAccessService(JdbcTemplate jdbc,ManagementAccess access,AccountSessionManager sessions,AccountMapper accounts,PasswordHasher passwords,ObjectMapper json) {
        this.jdbc=jdbc;this.access=access;this.sessions=sessions;this.accounts=accounts;this.passwords=passwords;this.json=json;
    }
    public List<Map<String,Object>> catalog() {
        access.require("access.manage");List<Map<String,Object>> values=new ArrayList<>();
        PermissionCatalog.LABELS.forEach((key,label)->values.add(map("key",key,"label",label,"reserved",PermissionCatalog.RESERVED.contains(key),"roomScoped",PermissionCatalog.ROOM_SCOPED.contains(key))));return values;
    }
    public List<Map<String,Object>> roles() {
        access.require("access.manage");
        List<Map<String,Object>> roles=jdbc.query("SELECT * FROM management_role ORDER BY id",(r,n)->map("id",r.getString("id"),"code",r.getString("code"),"name",r.getString("name"),"scopeType",r.getString("scope_type"),"builtin",r.getBoolean("builtin"),"version",r.getString("version"),"permissions",new ArrayList<String>()));
        Map<String,Map<String,Object>> index=new HashMap<>();for(Map<String,Object> role:roles)index.put((String)role.get("id"),role);
        jdbc.query("SELECT CAST(role_id AS CHAR) role_id,permission_key FROM management_role_permission ORDER BY role_id,permission_key",r->{
            Map<String,Object> role=index.get(r.getString("role_id"));if(role!=null)permissions(role).add(r.getString("permission_key"));
        });
        for(Map<String,Object> role:roles)if("SYSTEM_ADMIN".equals(role.get("code")))role.put("permissions",new ArrayList<>(PermissionCatalog.SYSTEM_IMPLICIT));return roles;
    }
    @SuppressWarnings("unchecked") private List<String> permissions(Map<String,Object> role) {return (List<String>)role.get("permissions");}
    @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> saveRole(String id,RoleInput input) {
        lockAuthorization();String name=input.name.trim();if(name.isEmpty())throw invalid("角色名称不能为空");
        Set<String> keys=new LinkedHashSet<>(input.permissions);
        if(!PermissionCatalog.LABELS.keySet().containsAll(keys) || !Collections.disjoint(keys,PermissionCatalog.RESERVED))throw invalid("自定义角色不能授予系统专有权限");
        if((keys.contains("resource.manage") || keys.contains("repair.process") || keys.contains("repair.work") || keys.contains("classroom.review")) && !"ASSIGNED_ROOMS".equals(input.scopeType))throw invalid("教室管理与维修处理角色须使用分配教室范围");
        dependencies(keys,"classroom.review","resource.read");dependencies(keys,"resource.manage","resource.read");dependencies(keys,"repair.work","resource.read");dependencies(keys,"repair.process","repair.read");dependencies(keys,"repair.read","resource.read");dependencies(keys,"reservation.read","resource.read");dependencies(keys,"statistics.read","resource.read");dependencies(keys,"student.manage","student.read");dependencies(keys,"violation.manage","violation.read");dependencies(keys,"violation.read","student.read");
        Map<String,Object> before=null;long role;
        if(id==null) {
            // The catalog lock and READ_COMMITTED make this count current after a waiting creator commits.
            if(jdbc.queryForObject("SELECT COUNT(*) FROM management_role",Long.class)>=100)throw invalid("最多100个角色");
            String code="CUSTOM_"+UUID.randomUUID().toString().replace("-","");
            jdbc.update("INSERT INTO management_role(code,name,scope_type,builtin) VALUES(?,?,?,0)",code,name,input.scopeType);
            role=jdbc.queryForObject("SELECT id FROM management_role WHERE code=?",Long.class,code);
        } else {
            role=number(id);List<Map<String,Object>> matches=jdbc.queryForList("SELECT * FROM management_role WHERE id=? FOR UPDATE",role);
            if(matches.isEmpty())throw new BusinessException(ErrorCode.NOT_FOUND);Map<String,Object> locked=matches.get(0);
            if(((Number)locked.get("builtin")).intValue()!=0)throw new BusinessException(ErrorCode.FORBIDDEN,"系统角色不可修改",null);
            if(jdbc.queryForObject("SELECT COUNT(*) FROM management_account_role WHERE account_id=? AND role_id=?",Long.class,sessions.currentAccount().getId(),role)>0)throw new BusinessException(ErrorCode.FORBIDDEN,"不能编辑分配给自己的角色",null);
            if(input.expectedVersion==null || !locked.get("version").toString().equals(input.expectedVersion))throw new BusinessException(ErrorCode.CONFLICT,"角色已变化，请刷新后重试",null);
            before=roleView(role);
            jdbc.update("UPDATE management_role SET name=?,scope_type=?,version=version+1 WHERE id=?",name,input.scopeType,role);
            jdbc.update("DELETE FROM management_role_permission WHERE role_id=?",role);
        }
        for(String key:keys)jdbc.update("INSERT INTO management_role_permission(role_id,permission_key) VALUES(?,?)",role,key);
        Map<String,Object> after=roleView(role);audit("MANAGEMENT_ROLE",role,name,before,after);return after;
    }
    private void dependencies(Set<String> keys,String permission,String read) {if(keys.contains(permission) && !keys.contains(read))throw invalid(permission+" 须同时授予 "+read);}
    private Map<String,Object> roleView(long id) {return roles().stream().filter(r->Long.toString(id).equals(r.get("id"))).findFirst().orElseThrow(()->new BusinessException(ErrorCode.NOT_FOUND));}
    public PageResult<Map<String,Object>> accounts(PageQuery query) {
        access.require("access.manage");long total=jdbc.queryForObject("SELECT COUNT(*) FROM login_account WHERE account_type='ADMIN'",Long.class);
        List<Long> ids=jdbc.queryForList("SELECT id FROM login_account WHERE account_type='ADMIN' ORDER BY id LIMIT ? OFFSET ?",Long.class,query.getPageSize(),((long)query.getPageNo()-1)*query.getPageSize());
        return new PageResult<>(accountViews(ids),total,query.getPageNo(),query.getPageSize());
    }
    private Map<String,Object> accountView(long id) {
        List<Map<String,Object>> values=accountViews(Collections.singletonList(id));
        if(values.isEmpty())throw new BusinessException(ErrorCode.NOT_FOUND);return values.get(0);
    }
    private List<Map<String,Object>> accountViews(List<Long> ids) {
        if(ids.isEmpty())return Collections.emptyList();
        String placeholders=String.join(",",Collections.nCopies(ids.size(),"?"));
        List<Map<String,Object>> rows=jdbc.query("SELECT id,login_name,email FROM login_account WHERE account_type='ADMIN' AND id IN ("+placeholders+") ORDER BY id",(r,n)->map("id",r.getString("id"),"loginName",r.getString("login_name"),"email",r.getString("email"),"roleIds",new ArrayList<String>(),"roomIds",new ArrayList<String>()),ids.toArray());
        Map<String,Map<String,Object>> index=new HashMap<>();for(Map<String,Object> row:rows)index.put((String)row.get("id"),row);
        jdbc.query("SELECT account_id,role_id FROM management_account_role WHERE account_id IN ("+placeholders+") ORDER BY account_id,role_id",r->{addGrant(index,r.getString("account_id"),"roleIds",r.getString("role_id"));},ids.toArray());
        jdbc.query("SELECT account_id,room_id FROM management_account_room WHERE account_id IN ("+placeholders+") ORDER BY account_id,room_id",r->{addGrant(index,r.getString("account_id"),"roomIds",r.getString("room_id"));},ids.toArray());
        for(Map<String,Object> row:rows)row.put("version",Digests.hex(row.get("roleIds").toString()+"/"+row.get("roomIds").toString()));return rows;
    }
    @SuppressWarnings("unchecked") private void addGrant(Map<String,Map<String,Object>> index,String account,String key,String value) {
        Map<String,Object> row=index.get(account);if(row!=null)((List<String>)row.get(key)).add(value);
    }
    @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> createAccount(AccountInput input) {
        lockAuthorization();PasswordRules.requireNew(input.initialPassword,"initialPassword");
        LoginAccount account=new LoginAccount();account.setAccountType("ADMIN");account.setLoginName(input.loginName);account.setEmail(input.email);account.setPasswordHash(passwords.hash(input.initialPassword));account.setMustChangePassword(false);account.setCredentialVersion(0L);
        try {accounts.insert(account);}catch(DuplicateKeyException duplicate) {throw new BusinessException(ErrorCode.CONFLICT,"管理账号已存在",null);}
        setGrants(account.getId(),input);Map<String,Object> after=accountView(account.getId());audit("ACCOUNT",account.getId(),account.getLoginName(),null,after);return after;
    }
    @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> assign(String id,GrantInput input) {
        long systemRole=lockAuthorization();long target=number(id);
        if(sessions.currentAccount().getId()==target)throw new BusinessException(ErrorCode.FORBIDDEN,"不能修改自己的角色或教室分配",null);
        LoginAccount account=accounts.lock(target);if(account==null || !"ADMIN".equals(account.getAccountType()))throw new BusinessException(ErrorCode.NOT_FOUND);
        Map<String,Object> before=accountView(target);
        if(input.expectedVersion==null || !input.expectedVersion.equals(before.get("version")))throw new BusinessException(ErrorCode.CONFLICT,"账号授权已变化，请刷新后重试",null);
        if(!input.roleIds.contains(Long.toString(systemRole)) && jdbc.queryForObject("SELECT COUNT(*) FROM management_account_role WHERE account_id=? AND role_id=?",Long.class,target,systemRole)>0
                && jdbc.queryForObject("SELECT COUNT(*) FROM management_account_role ar JOIN login_account a ON a.id=ar.account_id AND a.account_type='ADMIN' WHERE ar.role_id=?",Long.class,systemRole)<=1) {
            throw new BusinessException(ErrorCode.CONFLICT,"至少保留一个系统管理员",null);
        }
        setGrants(target,input);Map<String,Object> after=accountView(target);audit("ACCOUNT",target,account.getLoginName(),before,after);return after;
    }
    /** All authorization writers use this order: system role -> current authority -> target -> references.
     *  The immutable system row is a low-volume catalog mutex. Rechecking after it is acquired prevents
     *  two administrators from revoking each other with authority read before either commit. */
    private long lockAuthorization() {
        Long systemRole=jdbc.queryForObject("SELECT id FROM management_role WHERE code='SYSTEM_ADMIN' FOR UPDATE",Long.class);
        access.require("access.manage");return systemRole;
    }
    private void setGrants(long target,GrantInput input) {
        Set<Long> roles=new TreeSet<>(),rooms=new TreeSet<>();for(String id:input.roleIds)roles.add(number(id));for(String id:input.roomIds)rooms.add(number(id));
        // Stable order and row locks prevent a role update from racing an account assignment.
        for(Long role:roles)if(jdbc.queryForList("SELECT id FROM management_role WHERE id=? FOR SHARE",Long.class,role).isEmpty())throw invalid("角色不存在");
        for(Long room:rooms)if(jdbc.queryForList("SELECT id FROM study_room WHERE id=? AND (resource_status<>'ARCHIVED' OR EXISTS(SELECT 1 FROM management_account_room WHERE account_id=? AND room_id=study_room.id)) FOR SHARE",Long.class,room,target).isEmpty())throw invalid("只能分配未注销教室");
        jdbc.update("DELETE FROM management_account_role WHERE account_id=?",target);jdbc.update("DELETE FROM management_account_room WHERE account_id=?",target);
        for(Long role:roles)jdbc.update("INSERT INTO management_account_role(account_id,role_id) VALUES(?,?)",target,role);
        for(Long room:rooms)jdbc.update("INSERT INTO management_account_room(account_id,room_id) VALUES(?,?)",target,room);
    }
    private void audit(String type,long id,String label,Object before,Object after) {
        try {jdbc.update("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,details,event_key,occurred_at) VALUES(?,'ADMIN','MANAGE_ACCESS',?,?,?,?,?,UTC_TIMESTAMP(3))",sessions.currentAccount().getId(),type,id,label,json.writeValueAsString(map("before",before,"after",after)),Digests.sha256("MANAGE_ACCESS:"+UUID.randomUUID()));}
        catch(com.fasterxml.jackson.core.JsonProcessingException failure) {throw new IllegalStateException("Cannot encode access audit",failure);}
    }
    private long number(String raw) {try {long value=Long.parseLong(raw);if(value>0)return value;}catch(RuntimeException ignored) {}throw invalid("编号不正确");}
    private BusinessException invalid(String text) {return new BusinessException(ErrorCode.INVALID_PARAMETER,text,null);}
    private static Map<String,Object> map(Object... pairs) {Map<String,Object> map=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)map.put((String)pairs[i],pairs[i+1]);return map;}
}
