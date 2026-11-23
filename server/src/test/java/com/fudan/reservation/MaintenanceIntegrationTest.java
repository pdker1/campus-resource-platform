package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fudan.reservation.mapper.resource.RoomMaintenanceMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MvcResult;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@EnabledIfEnvironmentVariable(named = "RUN_MAINTENANCE_INTEGRATION", matches = "true")
@TestPropertySource(properties = "reservation.workflow-service-token=fixture-maintenance-service-token")
class MaintenanceIntegrationTest extends ReservationIntegrationTest {
    @SpyBean RoomMaintenanceMapper sources;
    String path(long target, String order) { return "/internal/v1/rooms/" + target + "/maintenance-orders/" + order; }
    MvcResult maintenance(long target, String order, String state) throws Exception {
        return mvc.perform(put(path(target, order)).header("X-Service-Token", "fixture-maintenance-service-token")
                .contentType(MediaType.APPLICATION_JSON).content(input("state", state))).andReturn();
    }
    MvcResult resource(long target, boolean isRoom, String state) throws Exception {
        return request(patch("/api/v1/admin/" + (isRoom ? "rooms/" : "seats/") + target + "/status")
                .contentType(MediaType.APPLICATION_JSON).content(input("resourceStatus", state)), admin);
    }
    @AfterEach void cleanupSources() {
        reset(sources);
        db.update("DELETE FROM room_maintenance_source WHERE study_room_id IN (?,?)", room, otherRoom);
    }

    @Test void entryCancelsSignedAndFutureReservationsWithDifferentMessagesAndPreservesHistory() throws Exception {
        String key = UUID.randomUUID().toString();
        String signed = data(create(seat1, 10, 11, key, t1)).path("id").asText();
        String future = create(seat2, 11, 12, t2);
        String outside = create(otherSeat, 12, 13, t1);
        now = at(10).minusSeconds(600);
        String code = data(getAs("/display/rooms/" + room, null)).path("code").asText();
        assertEquals(200, action("/student/reservations/" + signed + "/sign-ins", input("code", code), t1).getResponse().getStatus());
        assertEquals(200, maintenance(room, "repair-A", "IN_REPAIR").getResponse().getStatus());
        JsonNode record = data(getAs("/student/reservations/" + signed, t1));
        assertEquals("CANCELLED", record.path("status").asText());
        assertFalse(record.path("signedAt").isNull());
        assertEquals("RESOURCE_DISABLED", record.path("cancelReason").asText());
        assertEquals("CANCELLED", data(getAs("/student/reservations/" + future, t2)).path("status").asText());
        assertEquals("RESERVED", data(getAs("/student/reservations/" + outside, t1)).path("status").asText());
        assertTrue(db.queryForObject("SELECT body FROM mock_email WHERE reservation_id=? AND template_code='RESOURCE_CANCELLED'", String.class, signed).contains("结束使用"));
        assertFalse(db.queryForObject("SELECT body FROM mock_email WHERE reservation_id=? AND template_code='RESOURCE_CANCELLED'", String.class, future).contains("结束使用"));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id IN (?,?)", Integer.class, s1, s2));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE seat_id IN (?,?)", Integer.class, seat1, seat2));
        assertEquals("CANCELLED", data(create(seat1, 10, 11, key, t1)).path("status").asText());
        maintenance(room, "repair-A", "IN_REPAIR");
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id IN (?,?) AND template_code='RESOURCE_CANCELLED'", Integer.class, signed, future));
    }

    @Test void everyStudentEntryPointAndNewSeatsRemainBlockedUntilAcceptance() throws Exception {
        maintenance(room, "repair-A", "IN_REPAIR");
        JsonNode candidates = data(getAs("/student/rooms", t1));
        for (JsonNode candidate : candidates) assertNotEquals(Long.toString(room), candidate.path("id").asText());
        assertEquals(409, getAs("/student/rooms/" + room, t1).getResponse().getStatus());
        assertEquals(409, getAs("/student/rooms/" + room + "/seat-map?" + interval(10, 12), t1).getResponse().getStatus());
        assertEquals(409, getAs("/student/rooms/" + room + "/time-options?usageDate=" + day, t1).getResponse().getStatus());
        MvcResult rejected = create(seat1, 10, 12, UUID.randomUUID().toString(), t1);
        assertEquals(409, rejected.getResponse().getStatus());
        assertEquals(12004, body(rejected).path("code").asInt());
        assertTrue(data(getAs("/display/rooms/" + room, null)).path("code").isNull());
        long added = seat(room, "A103", 3);
        assertEquals(409, create(added, 10, 12, UUID.randomUUID().toString(), t1).getResponse().getStatus());
        assertTrue(data(getAs("/admin/rooms/" + room, admin)).path("maintenanceBlocked").asBoolean());
        maintenance(room, "repair-A", "ACCEPTED");
        assertEquals(201, create(added, 10, 12, UUID.randomUUID().toString(), t1).getResponse().getStatus());
    }

    @Test void overlappingSourcesAndManualRoomAndSeatDisablesAreIndependent() throws Exception {
        maintenance(room, "repair-A", "IN_REPAIR");
        maintenance(room, "repair-B", "IN_REPAIR");
        assertTrue(data(maintenance(room, "repair-A", "ACCEPTED")).path("maintenanceBlocked").asBoolean());
        assertEquals(200, resource(room, true, "DISABLED").getResponse().getStatus());
        assertEquals(200, resource(seat2, false, "DISABLED").getResponse().getStatus());
        JsonNode accepted = data(maintenance(room, "repair-B", "ACCEPTED"));
        assertFalse(accepted.path("maintenanceBlocked").asBoolean());
        assertEquals("DISABLED", accepted.path("effectiveResourceStatus").asText());
        assertEquals(200, resource(room, true, "ENABLED").getResponse().getStatus());
        JsonNode seats = data(getAs("/student/rooms/" + room + "/seat-map?" + interval(10, 12), t1)).path("seats");
        for (JsonNode seat : seats) if (seat.path("id").asText().equals(Long.toString(seat2))) assertEquals("UNAVAILABLE", seat.path("availability").asText());
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM room_maintenance_source WHERE study_room_id=?", Integer.class, room));
    }

    @Test void acceptedTombstonesRejectLateStartsAndWorkOrderRebinding() throws Exception {
        assertEquals("ACCEPTED", data(maintenance(room, "repair-late", "ACCEPTED")).path("state").asText());
        JsonNode late = data(maintenance(room, "repair-late", "IN_REPAIR"));
        assertEquals("ACCEPTED", late.path("state").asText());
        assertFalse(late.path("maintenanceBlocked").asBoolean());
        assertNull(db.queryForObject("SELECT started_at FROM room_maintenance_source WHERE work_order_id='repair-late'", java.sql.Timestamp.class));
        assertEquals(409, maintenance(otherRoom, "repair-late", "IN_REPAIR").getResponse().getStatus());
        assertEquals(200, resource(room, true, "ARCHIVED").getResponse().getStatus());
        assertEquals(409, maintenance(room, "new-order", "IN_REPAIR").getResponse().getStatus());
        assertEquals("ARCHIVED", data(maintenance(room, "new-order", "ACCEPTED")).path("effectiveResourceStatus").asText());
    }

    @Test void internalHttpRequiresServiceCredentialsAndStrictInput() throws Exception {
        assertEquals(401, request(put(path(room, "repair-A")).contentType(MediaType.APPLICATION_JSON).content(input("state", "IN_REPAIR")), admin).getResponse().getStatus());
        assertEquals(401, mvc.perform(get(path(room, "repair-A")).header("X-Service-Token", "wrong")).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get(path(room, "unknown")).header("X-Service-Token", "fixture-maintenance-service-token")).andReturn().getResponse().getStatus());
        assertEquals(400, maintenance(room, "repair-A", "COMPLETED").getResponse().getStatus());
        assertEquals(400, mvc.perform(put(path(room, "repair-A")).header("X-Service-Token", "fixture-maintenance-service-token").contentType(MediaType.APPLICATION_JSON)
                .content(input("state", "IN_REPAIR", "sourceModule", "M1"))).andReturn().getResponse().getStatus());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM room_maintenance_source WHERE study_room_id=?", Integer.class, room));
    }

    @Test void notificationFailureRollsBackSourceAndEveryCancellationThenSameOrderRetries() throws Exception {
        create(seat1, 10, 11, t1); create(seat2, 10, 11, t2);
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture"))
                .when(mail).insertBooking(eq(a2), anyString(), anyLong(), eq("RESOURCE_CANCELLED"), anyString(), anyString(), any(byte[].class), any(Instant.class));
        assertEquals(500, maintenance(room, "repair-A", "IN_REPAIR").getResponse().getStatus());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM room_maintenance_source WHERE study_room_id=?", Integer.class, room));
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND status='RESERVED'", Integer.class, room));
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE seat_id IN (?,?)", Integer.class, seat1, seat2));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id IN (?,?) AND template_code='RESOURCE_CANCELLED'", Integer.class, a1, a2));
        reset(mail);
        assertEquals(200, maintenance(room, "repair-A", "IN_REPAIR").getResponse().getStatus());
    }

    @Test void failedEntryRetainsIndependentlyCommittedTimeoutFacts() throws Exception {
        String missed = create(seat1, 9, 10, t1);
        String future = create(seat1, 11, 12, t1);
        now = at(10);
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture"))
                .when(mail).insertBooking(anyLong(), anyString(), anyLong(), eq("RESOURCE_CANCELLED"), anyString(), anyString(), any(byte[].class), any(Instant.class));
        assertEquals(500, maintenance(room, "repair-A", "IN_REPAIR").getResponse().getStatus());
        assertEquals("NO_SHOW", data(getAs("/student/reservations/" + missed, t1)).path("cancelReason").asText());
        assertEquals("RESERVED", data(getAs("/student/reservations/" + future, t1)).path("status").asText());
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=?", Integer.class, s1));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM room_maintenance_source WHERE study_room_id=?", Integer.class, room));
    }

    @Test void acceptanceStorageFailureKeepsBlockingSourceForRetry() throws Exception {
        maintenance(room, "repair-A", "IN_REPAIR");
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture")).when(sources).accept(eq("repair-A"), any(Instant.class));
        assertEquals(500, maintenance(room, "repair-A", "ACCEPTED").getResponse().getStatus());
        assertEquals("IN_REPAIR", db.queryForObject("SELECT state FROM room_maintenance_source WHERE work_order_id='repair-A'", String.class));
        reset(sources);
        assertFalse(data(maintenance(room, "repair-A", "ACCEPTED")).path("maintenanceBlocked").asBoolean());
    }

    @Test void racingBookingAndEntryCannotLeaveAnActiveReservationInMaintenance() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<MvcResult> repair = pool.submit(() -> { start.await(); return maintenance(room, "repair-A", "IN_REPAIR"); });
            Future<MvcResult> booking = pool.submit(() -> { start.await(); return create(seat1, 10, 12, UUID.randomUUID().toString(), t1); });
            start.countDown();
            assertEquals(200, repair.get(20, TimeUnit.SECONDS).getResponse().getStatus());
            int status = booking.get(20, TimeUnit.SECONDS).getResponse().getStatus();
            assertTrue(status == 201 || status == 409);
            assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND status IN ('RESERVED','SIGNED')", Integer.class, room));
            assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE seat_id IN (?,?)", Integer.class, seat1, seat2));
        } finally { pool.shutdownNow(); }
    }
}
