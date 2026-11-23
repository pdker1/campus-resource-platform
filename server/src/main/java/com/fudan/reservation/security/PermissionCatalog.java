package com.fudan.reservation.security;

import java.util.*;

public final class PermissionCatalog {
    private PermissionCatalog() {}
    public static final Map<String,String> LABELS;
    public static final Set<String> SYSTEM_IMPLICIT;
    public static final Set<String> RESERVED = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "access.manage", "system.settings.manage", "notification.read", "notification.manage", "classroom.configure", "classroom.final-review", "repair.escalation.read")));
    public static final Set<String> ROOM_SCOPED = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "resource.read", "resource.manage", "reservation.read", "repair.read", "repair.process", "repair.work", "classroom.review")));
    static {
        Map<String,String> labels=new LinkedHashMap<>();
        labels.put("resource.read","读取空间与座位"); labels.put("resource.manage","管理已有空间与座位");
        labels.put("reservation.read","查询预约"); labels.put("repair.read","读取维修工单");
        labels.put("repair.process","处理维修工单及管理端报修"); labels.put("statistics.read","读取全校运营统计");
        labels.put("repair.work","执行本人被派维修工单");labels.put("repair.escalation.read","读取全校超时升级工单");
        labels.put("student.read","读取全校学生名单"); labels.put("student.manage","管理学生与资格、重置学生密码");
        labels.put("violation.read","读取全校违约"); labels.put("violation.manage","撤销违约");
        labels.put("audit.read","读取全校操作记录"); labels.put("notification.read","读取全校邮件（含找回验证码）");
        labels.put("notification.manage","重试预约邮件投递"); labels.put("system.settings.manage","管理系统参数");
        labels.put("classroom.review","整教室申请初审"); labels.put("classroom.final-review","整教室申请终审");
        labels.put("classroom.configure","配置整室申请资格与可借教室");
        labels.put("access.manage","管理角色、管理账号与教室分配"); LABELS=Collections.unmodifiableMap(labels);
        Set<String> implicit=new LinkedHashSet<>(labels.keySet());
        // System coordination is not an appointment as a repair technician.
        implicit.remove("repair.work");SYSTEM_IMPLICIT=Collections.unmodifiableSet(implicit);
    }
}
