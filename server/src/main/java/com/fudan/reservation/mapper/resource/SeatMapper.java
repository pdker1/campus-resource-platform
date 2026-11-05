package com.fudan.reservation.mapper.resource;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.resource.Seat;
import com.fudan.reservation.vo.resource.SeatView;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface SeatMapper extends BaseMapper<Seat> {
    @Select("SELECT * FROM seat WHERE id=#{id} FOR SHARE") Seat share(long id);
    @Select("SELECT * FROM seat WHERE id=#{id} FOR UPDATE") Seat lock(long id);
    @Select("SELECT * FROM seat WHERE study_room_id=#{id} ORDER BY id FOR UPDATE") List<Seat> lockRoom(long id);
    @Update("UPDATE seat SET resource_status=#{status},archived_at=#{at} WHERE id=#{id}") int changeStatus(@Param("id") long id,@Param("status") String status,@Param("at") java.time.Instant at);
    String COLUMNS="CAST(id AS CHAR) id,CAST(study_room_id AS CHAR) study_room_id,seat_code,row_no,column_no,has_power,resource_status,archived_at,created_at,updated_at";
    @Select("<script>SELECT "+COLUMNS+" FROM seat WHERE study_room_id=#{id} <if test='status != null'>AND resource_status=#{status}</if> ORDER BY row_no,column_no,id</script>")
    List<SeatView> list(@Param("id") long id,@Param("status") String status);
    @Select("SELECT "+COLUMNS+" FROM seat WHERE id=#{id}") SeatView view(long id);
}
