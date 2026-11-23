package com.fudan.workflow.classroom;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;

public class ClassroomReviewInput {
    @JsonDeserialize(using=ClassroomString.class) public String comment;
}
