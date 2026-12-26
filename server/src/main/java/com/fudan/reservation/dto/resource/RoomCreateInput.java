package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

public class RoomCreateInput {
    @NotBlank @CharacterLength(max = 100)
    private String name;
    @NotNull @Pattern(regexp = "PUBLIC|DEPARTMENT")
    private String roomType;
    @NotBlank @CharacterLength(max = 200)
    private String locationDescription;
    @NotNull @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String buildingFloorId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String departmentId;
    @NotNull @Min(0) @Max(23)
    private Integer openHour;
    @NotNull @Min(1) @Max(24)
    private Integer closeHour;
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getRoomType() { return roomType; }
    public void setRoomType(String value) { this.roomType = value; }
    public String getLocationDescription() { return locationDescription; }
    public void setLocationDescription(String value) { this.locationDescription = value; }
    public String getBuildingFloorId() { return buildingFloorId; }
    public void setBuildingFloorId(String value) { this.buildingFloorId = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public Integer getOpenHour() { return openHour; }
    public void setOpenHour(Integer value) { this.openHour = value; }
    public Integer getCloseHour() { return closeHour; }
    public void setCloseHour(Integer value) { this.closeHour = value; }
}
