package com.fudan.workflow.assistant;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class AssistantFields {
    public String date;
    public Integer startHour;
    public Integer endHour;
    public String roomId;
    public String seatId;
    public String campus;
    public String building;
    public String floor;
    public Boolean hasPower;
    public String id;
    public String title;
    public String description;
    public String purpose;
    public String assigneeAccountId;
    public Integer rating;
    public String comment;
}
