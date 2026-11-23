package com.fudan.reservation.mapper.resource;

import com.fudan.reservation.vo.resource.MaintenanceSourceView;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import java.time.Instant;

@Mapper
public interface RoomMaintenanceMapper {
    @Select("SELECT CAST(m.study_room_id AS CHAR) room_id,m.work_order_id,m.source_module,m.state,"
            + "r.resource_status," + RoomMapper.MAINTENANCE_BLOCKED + " maintenance_blocked "
            + "FROM room_maintenance_source m JOIN study_room r ON r.id=m.study_room_id WHERE m.work_order_id=#{id}")
    MaintenanceSourceView view(String id);

    @Insert("INSERT INTO room_maintenance_source(study_room_id,work_order_id,source_module,state,started_at,accepted_at) "
            + "VALUES(#{room},#{order},'M3',#{state},#{started},#{accepted})")
    int insert(@Param("room") long room, @Param("order") String order, @Param("state") String state,
               @Param("started") Instant started, @Param("accepted") Instant accepted);

    @Update("UPDATE room_maintenance_source SET state='ACCEPTED',accepted_at=#{at} WHERE work_order_id=#{order} AND state='IN_REPAIR'")
    int accept(@Param("order") String order, @Param("at") Instant at);
}
