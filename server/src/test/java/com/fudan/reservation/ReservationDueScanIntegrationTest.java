package com.fudan.reservation;

import com.fudan.reservation.service.reservation.ReservationDueService;
import java.nio.file.Paths;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {"reservation.scheduling-enabled=false", "booking-email.enabled=false",
        "mybatis-plus.configuration.local-cache-scope=STATEMENT"})
@ActiveProfiles("local")
@EnabledIfEnvironmentVariable(named = "RUN_DUE_SCAN_INTEGRATION", matches = "true")
@Transactional(isolation = Isolation.READ_COMMITTED)
class ReservationDueScanIntegrationTest {
    private static final Instant START = Instant.parse("2031-05-06T02:00:00Z");
    @Autowired private JdbcTemplate db;
    @Autowired private ReservationDueService due;
    private final String prefix = "due-" + UUID.randomUUID().toString().substring(0, 8);
    private long department, room;
    private int sequence;

    @BeforeEach void prepareDedicatedFixture() {
        assertEquals("127.0.0.1", System.getenv("DB_HOST"));
        assertTrue(db.queryForObject("SELECT DATABASE()", String.class).matches("fudan_reservation_[a-z0-9_]+_agent_it"));
        assertEquals(Paths.get(System.getenv("DELIVERY_EXPECTED_DATADIR")).toAbsolutePath().normalize(),
                Paths.get(db.queryForObject("SELECT @@datadir", String.class)).toAbsolutePath().normalize());
        assertEquals(0, count("SELECT COUNT(*) FROM reservation"), "Requires a fresh dedicated database");
        department = db.queryForObject("SELECT MIN(id) FROM department", Long.class);
        db.update("INSERT INTO campus(name) VALUES(?)", prefix);
        db.update("INSERT INTO building(campus_id,name) VALUES(?,?)", lastId(), prefix);
        db.update("INSERT INTO building_floor(building_id,floor_label) VALUES(?,'1F')", lastId());
        db.update("INSERT INTO study_room(name,room_type,department_id,building_floor_id,location_description,open_hour,close_hour) "
                + "VALUES(?,'DEPARTMENT',?,?,'调度扫描专项',0,24)", prefix, department, lastId());
        room = lastId();
    }

    @Test void idleScanSkipsFutureReservationsAndStillProcessesTheFirstDueStudent() {
        for (int i = 0; i < 64; i++) reservation(START.plusSeconds(86400), false, START.minusSeconds(3600));
        long imminent = reservation(START, false, START.minusSeconds(3600));
        Instant idleTime = START.minusSeconds(901);
        due.catchUp(idleTime);
        long[] elapsedNanos = new long[5];
        long readsBefore = sessionSelects();
        for (int i = 0; i < elapsedNanos.length; i++) {
            long start = System.nanoTime();
            due.catchUp(idleTime);
            elapsedNanos[i] = System.nanoTime() - start;
        }
        long idleSelects = sessionSelects() - readsBefore;
        Arrays.sort(elapsedNanos);
        readsBefore = sessionSelects();
        due.catchUp(START.minusSeconds(900));
        long dueSelects = sessionSelects() - readsBefore;
        System.out.printf("due scan, 64 tomorrow + 1 today: idle SELECTs=%d, first reminder SELECTs=%d, idle median=%.3f ms%n",
                idleSelects / elapsedNanos.length, dueSelects, elapsedNanos[elapsedNanos.length / 2] / 1_000_000.0);
        assertEquals(1, count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'", imminent));
        assertEquals(1, count("SELECT COUNT(*) FROM mock_email"));
        assertEquals(elapsedNanos.length, idleSelects, "Each idle scan should issue only its candidate query");
    }

    @Test void catchesUpSignedRemindersAndAdjacentOrdersInOriginalNodeOrder() {
        long first = reservation(START, true, START.minusSeconds(900));
        db.update("INSERT INTO reservation(student_id,study_room_id,seat_id,usage_date,start_at,end_at,request_key_hash,"
                        + "request_payload_hash,created_at) SELECT student_id,study_room_id,seat_id,usage_date,end_at,"
                        + "DATE_ADD(end_at,INTERVAL 1 HOUR),UNHEX(SHA2(UUID(),256)),request_payload_hash,created_at "
                        + "FROM reservation WHERE id=?", first);
        long adjacent = lastId();
        allocateSlot(adjacent);
        // First scan after downtime crosses the signed reminder, continuation and previous end.
        due.catchUp(START.plusSeconds(3600));
        due.catchUp(START.plusSeconds(3600));
        assertEquals("COMPLETED", db.queryForObject("SELECT status FROM reservation WHERE id=?", String.class, first));
        assertEquals("AUTO", db.queryForObject("SELECT sign_in_source FROM reservation WHERE id=?", String.class, adjacent));
        assertEquals(Timestamp.from(START.plusSeconds(3600)), db.queryForObject("SELECT signed_at FROM reservation WHERE id=?", Timestamp.class, adjacent));
        assertEquals(2, count("SELECT COUNT(*) FROM mock_email WHERE template_code='BEFORE_REMINDER'"));
        assertEquals(0, count("SELECT COUNT(*) FROM violation_record"));
        assertEquals(0, count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?", first));
        assertEquals(1, count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?", adjacent));
    }

    @Test void signedBookingCanStillNeedItsFirstReminderWhileLateCreationSkipsIt() {
        long signed = reservation(START, true, START.minusSeconds(900));
        reservation(START, false, START.minusSeconds(899));
        due.catchUp(START.minusSeconds(899));
        assertEquals(1, count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'", signed));
        assertEquals(1, count("SELECT COUNT(*) FROM mock_email"));
        long before = sessionSelects();
        due.catchUp(START.minusSeconds(899));
        assertEquals(1, sessionSelects() - before);
    }

    private long reservation(Instant start, boolean signed, Instant created) {
        sequence++;
        String label = prefix + "-" + sequence;
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) "
                + "VALUES('STUDENT',?,'scan@example.invalid','unused',0)", label);
        long account = lastId();
        db.update("INSERT INTO student_profile(account_id,name,department_id) VALUES(?,'扫描验证',?)", account, department);
        long student = lastId();
        db.update("INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(?,?,1,?,0)", room, label, sequence);
        long seat = lastId();
        db.update("INSERT INTO reservation(student_id,study_room_id,seat_id,usage_date,start_at,end_at,status,signed_at,sign_in_source,"
                        + "request_key_hash,request_payload_hash,created_at) VALUES(?,?,?,DATE(DATE_ADD(?,INTERVAL 8 HOUR)),?,?,?,?,?,"
                        + "UNHEX(SHA2(UUID(),256)),UNHEX(SHA2(UUID(),256)),?)",
                student, room, seat, Timestamp.from(start), Timestamp.from(start), Timestamp.from(start.plusSeconds(3600)),
                signed ? "SIGNED" : "RESERVED", signed ? Timestamp.from(start.minusSeconds(900)) : null, signed ? "MANUAL" : null, Timestamp.from(created));
        long reservation = lastId();
        allocateSlot(reservation);
        return reservation;
    }

    private void allocateSlot(long reservation) {
        db.update("INSERT INTO reservation_slot(reservation_id,student_id,seat_id,slot_start_at) "
                + "SELECT id,student_id,seat_id,start_at FROM reservation WHERE id=?", reservation);
    }

    private long lastId() { return db.queryForObject("SELECT LAST_INSERT_ID()", Long.class); }
    private int count(String sql, Object... args) { return db.queryForObject(sql, Integer.class, args); }
    private long sessionSelects() {
        return db.queryForObject("SHOW SESSION STATUS LIKE 'Com_select'", (row, index) -> row.getLong(2));
    }
}
