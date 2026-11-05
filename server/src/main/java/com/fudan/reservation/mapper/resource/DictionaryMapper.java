package com.fudan.reservation.mapper.resource;

import com.fudan.reservation.vo.resource.*;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface DictionaryMapper {
    @Select("SELECT CAST(id AS CHAR) id,name FROM campus ORDER BY id") List<CampusView> campuses();
    @Select("<script>SELECT CAST(id AS CHAR) id,CAST(campus_id AS CHAR) campus_id,name FROM building <if test='id != null'>WHERE campus_id=#{id}</if> ORDER BY id</script>") List<BuildingView> buildings(@Param("id") Long campusId);
    @Select("<script>SELECT CAST(id AS CHAR) id,CAST(building_id AS CHAR) building_id,floor_label FROM building_floor <if test='id != null'>WHERE building_id=#{id}</if> ORDER BY id</script>") List<FloorView> floors(@Param("id") Long buildingId);
    @Select("SELECT CAST(id AS CHAR) id,name FROM department ORDER BY id") List<DepartmentView> departments();
    @Select("SELECT CAST(id AS CHAR) id,name FROM campus WHERE id=#{id}") CampusView campus(long id);
    @Select("SELECT CAST(id AS CHAR) id,CAST(campus_id AS CHAR) campus_id,name FROM building WHERE id=#{id}") BuildingView building(long id);
    @Select("SELECT CAST(id AS CHAR) id,CAST(building_id AS CHAR) building_id,floor_label FROM building_floor WHERE id=#{id}") FloorView floor(long id);
    @Select("SELECT CAST(id AS CHAR) id,name FROM department WHERE id=#{id}") DepartmentView department(long id);
}
