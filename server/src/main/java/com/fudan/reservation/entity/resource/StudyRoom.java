package com.fudan.reservation.entity.resource;

import com.baomidou.mybatisplus.annotation.TableName;
@TableName("study_room")
public class StudyRoom {
    private Long id;
    private String name;
    private String roomType;
    private Long buildingFloorId;
    private Long departmentId;
    private String locationDescription;
    private Integer openHour;
    private Integer closeHour;
    private String resourceStatus;
    private Boolean classroomBookingEnabled;
    public boolean getClassroomBookingEnabled() { return Boolean.TRUE.equals(classroomBookingEnabled); }
    public void setClassroomBookingEnabled(Boolean value) { classroomBookingEnabled=value; }
    private java.time.Instant archivedAt;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getRoomType() { return roomType; }
    public void setRoomType(String value) { this.roomType = value; }
    public Long getBuildingFloorId() { return buildingFloorId; }
    public void setBuildingFloorId(Long value) { this.buildingFloorId = value; }
    public Long getDepartmentId() { return departmentId; }
    public void setDepartmentId(Long value) { this.departmentId = value; }
    public String getLocationDescription() { return locationDescription; }
    public void setLocationDescription(String value) { this.locationDescription = value; }
    public Integer getOpenHour() { return openHour; }
    public void setOpenHour(Integer value) { this.openHour = value; }
    public Integer getCloseHour() { return closeHour; }
    public void setCloseHour(Integer value) { this.closeHour = value; }
    public String getResourceStatus() { return resourceStatus; }
    public void setResourceStatus(String value) { this.resourceStatus = value; }
    public java.time.Instant getArchivedAt() { return archivedAt; }
    public void setArchivedAt(java.time.Instant value) { this.archivedAt = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
}
