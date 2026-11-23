package com.fudan.workflow.classroom;

import com.fudan.workflow.WorkflowException;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import static org.junit.jupiter.api.Assertions.*;

class ClassroomRulesTest {
    @Test void sevenBeijingDaysAllowLongSameDayIntervalsWithoutBorrowingPersonalFourHourLimit() {
        Instant now=Instant.parse("2026-11-23T01:00:00Z");
        assertDoesNotThrow(()->ClassroomRules.interval(ClassroomRules.instant("2026-11-29T00:00:00Z"),ClassroomRules.instant("2026-11-29T16:00:00Z"),now));
        assertThrows(WorkflowException.class,()->ClassroomRules.interval(Instant.parse("2026-11-30T00:00:00Z"),Instant.parse("2026-11-30T01:00:00Z"),now));
        assertThrows(WorkflowException.class,()->ClassroomRules.interval(Instant.parse("2026-11-23T15:00:00Z"),Instant.parse("2026-11-23T17:00:00Z"),now));
        assertThrows(WorkflowException.class,()->ClassroomRules.interval(now,now.plusSeconds(3600),now));
    }
    @Test void wireFormatRejectsNonWholeHoursAndOffsetsAndDeadlineUsesEarlierBoundary() {
        assertThrows(WorkflowException.class,()->ClassroomRules.instant("2026-11-24T02:30:00Z"));
        assertThrows(WorkflowException.class,()->ClassroomRules.instant("2026-11-24T02:00:00+00:00"));
        Instant now=Instant.parse("2026-11-23T00:00:00Z");
        assertEquals(now.plusSeconds(86400),ClassroomRules.deadline(now,now.plusSeconds(90000)));
        assertEquals(now.plusSeconds(3600),ClassroomRules.deadline(now,now.plusSeconds(3600)));
        assertEquals(500,ClassroomRules.text(String.join("",java.util.Collections.nCopies(500,"😀")),500).codePointCount(0,1000));
        assertThrows(WorkflowException.class,()->ClassroomRules.text(String.join("",java.util.Collections.nCopies(501,"😀")),500));
    }
    @Test void jsonDoesNotCoerceNumbersOrBooleansIntoM2StringFields() {
        com.fasterxml.jackson.databind.ObjectMapper json=new com.fasterxml.jackson.databind.ObjectMapper();
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"roomId\":12}",CreateClassroomInput.class));
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"comment\":true}",ClassroomReviewInput.class));
    }
}
