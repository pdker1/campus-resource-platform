package com.fudan.reservation.dto.reservation;

public class AvailabilityQuery extends IntervalQuery {
    private String campusId;
    private String buildingId;
    private String buildingFloorId;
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
