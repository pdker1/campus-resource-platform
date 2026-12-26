package com.fudan.reservation.vo.resource;



public class RoomView {
    private String id;
    private String name;
    private String roomType;
    private String buildingFloorId;
    private String departmentId;
    private String locationDescription;
    private Integer openHour;
    private Integer closeHour;
    private String resourceStatus;
    private Boolean classroomBookingEnabled;
    private Integer registeredSeatCount;
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    public Integer getRegisteredSeatCount() { return registeredSeatCount; }
    public void setRegisteredSeatCount(Integer value) { registeredSeatCount=value; }
    public boolean getClassroomBookingEnabled() { return Boolean.TRUE.equals(classroomBookingEnabled); }
    public void setClassroomBookingEnabled(Boolean value) { classroomBookingEnabled=value; }
    private boolean maintenanceBlocked;
    private java.time.Instant archivedAt;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    private String campusId;
    private String campusName;
    private String buildingId;
    private String buildingName;
    private String floorLabel;
    private String departmentName;
    public String getId() { return id; }
    public void setId(String value) { this.id = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getRoomType() { return roomType; }
    public void setRoomType(String value) { this.roomType = value; }
    public String getBuildingFloorId() { return buildingFloorId; }
    public void setBuildingFloorId(String value) { this.buildingFloorId = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getLocationDescription() { return locationDescription; }
    public void setLocationDescription(String value) { this.locationDescription = value; }
    public Integer getOpenHour() { return openHour; }
    public void setOpenHour(Integer value) { this.openHour = value; }
    public Integer getCloseHour() { return closeHour; }
    public void setCloseHour(Integer value) { this.closeHour = value; }
    public String getResourceStatus() { return resourceStatus; }
    public void setResourceStatus(String value) { this.resourceStatus = value; }
    public boolean getMaintenanceBlocked() { return maintenanceBlocked; }
    public void setMaintenanceBlocked(boolean value) { this.maintenanceBlocked = value; }
    public String getEffectiveResourceStatus() {
        return "ENABLED".equals(resourceStatus) && maintenanceBlocked ? "DISABLED" : resourceStatus;
    }
    public java.time.Instant getArchivedAt() { return archivedAt; }
    public void setArchivedAt(java.time.Instant value) { this.archivedAt = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
    public String getCampusId() { return campusId; }
    public void setCampusId(String value) { this.campusId = value; }
    public String getCampusName() { return campusName; }
    public void setCampusName(String value) { this.campusName = value; }
    public String getBuildingId() { return buildingId; }
    public void setBuildingId(String value) { this.buildingId = value; }
    public String getBuildingName() { return buildingName; }
    public void setBuildingName(String value) { this.buildingName = value; }
    public String getFloorLabel() { return floorLabel; }
    public void setFloorLabel(String value) { this.floorLabel = value; }
    public String getDepartmentName() { return departmentName; }
    public void setDepartmentName(String value) { this.departmentName = value; }
}
