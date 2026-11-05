package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

public class StudentRoomQuery {
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String campusId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String buildingId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String buildingFloorId;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String studyRoomId;
    public String getCampusId() { return campusId; }
    public void setCampusId(String value) { this.campusId = value; }
    public String getBuildingId() { return buildingId; }
    public void setBuildingId(String value) { this.buildingId = value; }
    public String getBuildingFloorId() { return buildingFloorId; }
    public void setBuildingFloorId(String value) { this.buildingFloorId = value; }
    public String getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(String value) { this.studyRoomId = value; }
}
