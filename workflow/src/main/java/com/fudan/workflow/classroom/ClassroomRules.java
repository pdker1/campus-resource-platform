package com.fudan.workflow.classroom;

import com.fudan.workflow.WorkflowException;
import java.time.*;

public final class ClassroomRules {
    private ClassroomRules() {}
    public static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    public static Instant instant(String value) {
        try {
            if(value==null || !value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:00:00(?:\\.000)?Z")) throw new IllegalArgumentException();
            return Instant.parse(value);
        } catch(RuntimeException invalid) { throw invalid("时间须为UTC Z格式的整点时刻"); }
    }
    public static void interval(Instant start,Instant end,Instant now) {
        LocalDate date=start.atZone(ZONE).toLocalDate(),today=now.atZone(ZONE).toLocalDate();
        ZonedDateTime localEnd=end.atZone(ZONE);
        boolean sameDay=localEnd.toLocalDate().equals(date) || (localEnd.toLocalDate().equals(date.plusDays(1)) && localEnd.toLocalTime().equals(LocalTime.MIDNIGHT));
        if(!start.isAfter(now) || !end.isAfter(start) || date.isBefore(today) || date.isAfter(today.plusDays(6)) || !sameDay)
            throw invalid("请选择今天至第七天内的未来整点，并在同一使用日内结束");
    }
    public static Instant deadline(Instant submitted,Instant start) {
        Instant daily=submitted.plusSeconds(86400);return daily.isBefore(start)?daily:start;
    }
    public static String text(String value,int maximum) {
        if(value==null)return "";
        if(value.codePointCount(0,value.length())>maximum)throw invalid("文字长度超出允许范围");
        return value.trim();
    }
    public static WorkflowException invalid(String message) { return new WorkflowException(400,10001,message); }
    public static WorkflowException conflict() { return new WorkflowException(409,10005,"当前申请状态不允许该操作，请先核对结果"); }
}
