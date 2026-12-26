package com.fudan.reservation.dto.reservation;

import com.fudan.reservation.dto.resource.StudentRoomQuery;

public class RoomTimeOptionsQuery extends StudentRoomQuery {
    private String usageDate;
    private Integer startHour;
    private String hasPower;

    public String getUsageDate() { return usageDate; }
    public void setUsageDate(String usageDate) { this.usageDate = usageDate; }
    public Integer getStartHour() { return startHour; }
    public void setStartHour(Integer startHour) { this.startHour = startHour; }
    public String getHasPower() { return hasPower; }
    public void setHasPower(String hasPower) { this.hasPower = hasPower; }
}
