package com.fudan.reservation.mapper.audit;

import org.apache.ibatis.annotations.*;
import java.time.Instant;
import java.util.List;
import com.fudan.reservation.dto.audit.OperationLogRow;

@Mapper
public interface OperationLogMapper {
    @Insert("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,reason,details,event_key,occurred_at) "
            + "VALUES(#{operator},'ADMIN','ADMIN_RESET_PASSWORD','ACCOUNT',#{account},#{label},#{reason},JSON_OBJECT('identityVerified',TRUE),#{event},#{at})")
    int insertManualReset(@Param("operator") long operator,@Param("account") long account,@Param("label") String label,
                          @Param("reason") String reason,@Param("event") byte[] event,@Param("at") Instant at);
    @Insert("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,details,event_key,occurred_at) "
            + "VALUES(#{operator},'ADMIN','UPDATE_ROOM_RULES','ROOM',#{room},#{label},#{details},#{event},#{at})")
    int insertRoomHours(@Param("operator") long operator,@Param("room") long room,@Param("label") String label,
                        @Param("details") String details,@Param("event") byte[] event,@Param("at") Instant at);
    @Insert("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,event_key,occurred_at) "
            + "VALUES(#{id},'EMAIL_SELF_SERVICE','EMAIL_RESET_PASSWORD','ACCOUNT',#{id},#{label},#{event},#{at})")
    int insertEmailReset(@Param("id") long id, @Param("label") String label, @Param("event") byte[] event, @Param("at") Instant at);
    @Select("SELECT COUNT(*) FROM operation_log WHERE event_key=#{event}")
    int eventExists(byte[] event);
    @Insert("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,reason,event_key,occurred_at) VALUES(#{operator},'ADMIN',#{action},#{type},#{id},#{label},#{reason},#{event},#{at})")
    int insertManagement(@Param("operator") long operator,@Param("action") String action,@Param("type") String type,@Param("id") long id,@Param("label") String label,@Param("reason") String reason,@Param("event") byte[] event,@Param("at") Instant at);
    String FILTER = "<where><if test='source != null'>operation_source=#{source}</if>"
            + "<if test='action != null'>AND action_type=#{action}</if><if test='type != null'>AND object_type=#{type}</if>"
            + "<if test='id != null'>AND object_id=#{id}</if></where>";
    @Select("<script>SELECT CAST(id AS CHAR) id,CAST(operator_account_id AS CHAR) operatorAccountId,operation_source operationSource,"
            + "action_type actionType,object_type objectType,CAST(object_id AS CHAR) objectId,object_label objectLabel,reason,"
            + "CAST(details AS CHAR) details,result_status resultStatus,occurred_at occurredAt,created_at createdAt "
            + "FROM operation_log " + FILTER + " ORDER BY occurred_at DESC,id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<OperationLogRow> list(@Param("source") String source, @Param("action") String action, @Param("type") String type,
                                 @Param("id") Long id, @Param("limit") int limit, @Param("offset") long offset);
    @Select("<script>SELECT COUNT(*) FROM operation_log " + FILTER + "</script>")
    long count(@Param("source") String source, @Param("action") String action, @Param("type") String type, @Param("id") Long id);
}
