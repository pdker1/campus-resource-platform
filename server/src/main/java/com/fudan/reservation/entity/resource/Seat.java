package com.fudan.reservation.entity.resource;

import com.baomidou.mybatisplus.annotation.TableName;
@TableName("seat")
public class Seat {
    private Long id;
    private Long studyRoomId;
    private String seatCode;
    private Long rowNo;
    private Long columnNo;
    private Boolean hasPower;
    private String resourceStatus;
    private java.time.Instant archivedAt;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public Long getStudyRoomId() { return studyRoomId; }
    public void setStudyRoomId(Long value) { this.studyRoomId = value; }
    public String getSeatCode() { return seatCode; }
    public void setSeatCode(String value) { this.seatCode = value; }
    public Long getRowNo() { return rowNo; }
    public void setRowNo(Long value) { this.rowNo = value; }
    public Long getColumnNo() { return columnNo; }
    public void setColumnNo(Long value) { this.columnNo = value; }
    public Boolean getHasPower() { return hasPower; }
    public void setHasPower(Boolean value) { this.hasPower = value; }
    public String getResourceStatus() { return resourceStatus; }
    public void setResourceStatus(String value) { this.resourceStatus = value; }
    public java.time.Instant getArchivedAt() { return archivedAt; }
    public void setArchivedAt(java.time.Instant value) { this.archivedAt = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
}
