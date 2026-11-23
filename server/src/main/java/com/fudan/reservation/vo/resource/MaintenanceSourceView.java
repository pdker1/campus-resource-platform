package com.fudan.reservation.vo.resource;

public class MaintenanceSourceView {
    private String roomId;
    private String workOrderId;
    private String sourceModule;
    private String state;
    private boolean maintenanceBlocked;
    private String resourceStatus;

    public String getRoomId() { return roomId; }
    public void setRoomId(String value) { this.roomId = value; }
    public String getWorkOrderId() { return workOrderId; }
    public void setWorkOrderId(String value) { this.workOrderId = value; }
    public String getSourceModule() { return sourceModule; }
    public void setSourceModule(String value) { this.sourceModule = value; }
    public String getState() { return state; }
    public void setState(String value) { this.state = value; }
    public boolean getMaintenanceBlocked() { return maintenanceBlocked; }
    public void setMaintenanceBlocked(boolean value) { this.maintenanceBlocked = value; }
    public String getResourceStatus() { return resourceStatus; }
    public void setResourceStatus(String value) { this.resourceStatus = value; }
    public String getEffectiveResourceStatus() {
        return "ENABLED".equals(resourceStatus) && maintenanceBlocked ? "DISABLED" : resourceStatus;
    }
}
