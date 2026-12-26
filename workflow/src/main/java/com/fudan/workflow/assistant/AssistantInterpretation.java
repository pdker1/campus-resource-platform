package com.fudan.workflow.assistant;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class AssistantInterpretation {
    public String intent;
    public String action;
    public String scope;
    public AssistantFields fields;
    public List<String> clear;
    public String clarification;
}
