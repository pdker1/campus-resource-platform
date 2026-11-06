package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

public class RoomQuery extends com.fudan.reservation.dto.common.PageQuery {
    @CharacterLength(max = 100)
    private String keyword;
    @Pattern(regexp = "PUBLIC|DEPARTMENT")
    private String roomType;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String campusId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String buildingId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String buildingFloorId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String departmentId;
    @Pattern(regexp = "ENABLED|DISABLED|ARCHIVED")
    private String resourceStatus;
    public String getKeyword() { return keyword; }
    public void setKeyword(String value) { this.keyword = value; }
    public String getRoomType() { return roomType; }
    public void setRoomType(String value) { this.roomType = value; }
    public String getCampusId() { return campusId; }
    public void setCampusId(String value) { this.campusId = value; }
    public String getBuildingId() { return buildingId; }
    public void setBuildingId(String value) { this.buildingId = value; }
    public String getBuildingFloorId() { return buildingFloorId; }
    public void setBuildingFloorId(String value) { this.buildingFloorId = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getResourceStatus() { return resourceStatus; }
    public void setResourceStatus(String value) { this.resourceStatus = value; }
}
