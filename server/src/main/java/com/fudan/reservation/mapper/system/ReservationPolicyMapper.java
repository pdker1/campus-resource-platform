package com.fudan.reservation.mapper.system;

import com.fudan.reservation.entity.system.ReservationPolicy;
import org.apache.ibatis.annotations.*;
import java.time.Instant;

@Mapper
public interface ReservationPolicyMapper {
    String READ = "SELECT id,max_single_hours,version,updated_at FROM reservation_policy WHERE policy_key='GLOBAL'";
    @Select(READ) ReservationPolicy current();
    @Select(READ + " FOR SHARE") ReservationPolicy share();
    @Select(READ + " FOR UPDATE") ReservationPolicy lock();
    @Update("UPDATE reservation_policy SET max_single_hours=#{hours},version=version+1,updated_by=#{actor},updated_at=#{at} WHERE id=#{id} AND version=#{version}")
    int update(@Param("id") long id, @Param("hours") int hours, @Param("version") long version,
               @Param("actor") long actor, @Param("at") Instant at);
    @Insert("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,details,event_key,occurred_at) "
            + "VALUES(#{actor},'ADMIN','UPDATE_SYSTEM_SETTINGS','SYSTEM_SETTINGS',#{id},'全局单笔预约上限',#{details},#{event},#{at})")
    int audit(@Param("actor") long actor, @Param("id") long id, @Param("details") String details,
              @Param("event") byte[] event, @Param("at") Instant at);
}
