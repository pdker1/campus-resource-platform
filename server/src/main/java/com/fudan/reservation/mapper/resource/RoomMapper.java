package com.fudan.reservation.mapper.resource;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.fudan.reservation.entity.resource.StudyRoom;
import com.fudan.reservation.vo.resource.RoomView;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface RoomMapper extends BaseMapper<StudyRoom> {
    String MAINTENANCE_BLOCKED = "EXISTS (SELECT 1 FROM room_maintenance_source maintenance "
            + "WHERE maintenance.study_room_id=r.id AND maintenance.state='IN_REPAIR')";
    String COLUMNS="CAST(r.id AS CHAR) id,r.name,r.room_type,CAST(r.building_floor_id AS CHAR) building_floor_id,"
            + "CAST(r.department_id AS CHAR) department_id,r.location_description,r.open_hour,r.close_hour,r.resource_status,"
            + "r.classroom_booking_enabled,r.archived_at,r.created_at,r.updated_at,CAST(b.campus_id AS CHAR) campus_id,c.name campus_name,"
            + "CAST(f.building_id AS CHAR) building_id,b.name building_name,f.floor_label,d.name department_name,"
            + MAINTENANCE_BLOCKED + " maintenance_blocked";
    String JOINS=" FROM study_room r LEFT JOIN building_floor f ON f.id=r.building_floor_id "
            + "LEFT JOIN building b ON b.id=f.building_id LEFT JOIN campus c ON c.id=b.campus_id LEFT JOIN department d ON d.id=r.department_id ";
    String FILTER="<where><if test='keyword != null'> r.name LIKE #{keyword} ESCAPE '!' </if>"
            + "<if test='type != null'> AND r.room_type=#{type} </if>"
            + "<if test='campus != null'> AND b.campus_id=#{campus} </if><if test='building != null'> AND f.building_id=#{building} </if>"
            + "<if test='floor != null'> AND r.building_floor_id=#{floor} </if>"
            + "<if test='department != null'> AND r.department_id=#{department} </if><if test='status != null'> AND r.resource_status=#{status} </if><if test='scope != null'><choose><when test='scope.size() > 0'>AND r.id IN <foreach collection='scope' item='allowed' open='(' separator=',' close=')'>#{allowed}</foreach></when><otherwise>AND 1=0</otherwise></choose></if></where>";
    @Select("<script>SELECT "+COLUMNS+JOINS+FILTER+" ORDER BY r.id LIMIT #{limit} OFFSET #{offset}</script>")
    List<RoomView> list(@Param("keyword") String keyword,@Param("type") String type,@Param("campus") Long campus,@Param("building") Long building,@Param("floor") Long floor,
                        @Param("department") Long department,@Param("status") String status,@Param("limit") int limit,@Param("offset") long offset,@Param("scope") List<Long> scope);
    @Select("<script>SELECT COUNT(*) "+JOINS+FILTER+"</script>")
    long count(@Param("keyword") String keyword,@Param("type") String type,@Param("campus") Long campus,@Param("building") Long building,@Param("floor") Long floor,@Param("department") Long department,@Param("status") String status,@Param("scope") List<Long> scope);
    String CLASSROOM_COLUMNS=COLUMNS+",(SELECT COUNT(*) FROM seat s WHERE s.study_room_id=r.id AND s.resource_status!='ARCHIVED') registered_seat_count";
    @Select("SELECT "+CLASSROOM_COLUMNS+JOINS+"WHERE r.classroom_booking_enabled=1 AND r.resource_status='ENABLED' AND NOT "+MAINTENANCE_BLOCKED+" ORDER BY r.id") List<RoomView> classroomCandidates();
    @Select("SELECT "+CLASSROOM_COLUMNS+JOINS+"WHERE r.id=#{id}") RoomView classroomCandidate(long id);
    @Select("SELECT "+COLUMNS+JOINS+"WHERE r.id=#{id}") RoomView view(long id);
    @Select("SELECT * FROM study_room WHERE id=#{id} FOR SHARE") StudyRoom share(long id);
    @Select("SELECT * FROM study_room WHERE id=#{id} FOR UPDATE") StudyRoom lock(long id);
    @Select("SELECT " + MAINTENANCE_BLOCKED + " FROM study_room r WHERE r.id=#{id}")
    boolean hasMaintenance(long id);
    @Select("<script>SELECT "+COLUMNS+JOINS+"WHERE r.resource_status != 'ARCHIVED' AND (r.room_type='PUBLIC' OR r.department_id=#{department}) "
            + "AND NOT " + MAINTENANCE_BLOCKED + " "
            + "<if test='campus != null'> AND b.campus_id=#{campus} </if><if test='building != null'> AND f.building_id=#{building} </if>"
            + "<if test='floor != null'> AND r.building_floor_id=#{floor} </if><if test='room != null'> AND r.id=#{room} </if> ORDER BY r.id</script>")
    List<RoomView> candidates(@Param("department") long department,@Param("campus") Long campus,@Param("building") Long building,@Param("floor") Long floor,@Param("room") Long room);
    @Select("SELECT COUNT(*) FROM reservation WHERE study_room_id=#{id} AND status IN ('RESERVED','SIGNED') "
            + "AND (HOUR(DATE_ADD(start_at, INTERVAL 8 HOUR)) < #{open} "
            + "OR TIMESTAMPDIFF(SECOND,CAST(usage_date AS DATETIME),DATE_ADD(end_at, INTERVAL 8 HOUR)) > #{close}*3600)")
    long excludedReservations(@Param("id") long id,@Param("open") int open,@Param("close") int close);
    @Update("UPDATE study_room SET resource_status=#{status},archived_at=#{at} WHERE id=#{id}") int changeStatus(@Param("id") long id,@Param("status") String status,@Param("at") java.time.Instant at);
    @Update("UPDATE study_room SET open_hour=#{open},close_hour=#{close} WHERE id=#{id}")
    int updateHours(@Param("id") long id,@Param("open") int open,@Param("close") int close);
}
