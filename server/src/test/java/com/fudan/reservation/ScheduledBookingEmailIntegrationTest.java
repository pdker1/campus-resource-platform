package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.security.PasswordHasher;
import com.fudan.reservation.service.reservation.ReservationDueService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import javax.mail.Session;
import javax.mail.internet.MimeMessage;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Both workers run normally. The test advances business time and reads committed facts and received EML. */
@SpringBootTest(properties = {"reservation.scheduling-enabled=true", "reservation.due-scan-delay=100", "booking-email.scan-delay-ms=100"})
@AutoConfigureMockMvc
@ActiveProfiles("local")
@Import(ScheduledBookingEmailIntegrationTest.TimeConfiguration.class)
@DirtiesContext
@EnabledIfEnvironmentVariable(named = "RUN_SCHEDULED_EMAIL_INTEGRATION", matches = "true")
class ScheduledBookingEmailIntegrationTest {
    private static final Instant START = Instant.parse("2031-05-06T02:00:00Z");
    private static final AtomicReference<Instant> now = new AtomicReference<>(START.minusSeconds(7200));
    private final String marker = "scheduled-" + UUID.randomUUID().toString().substring(0, 12);
    private final Path mailbox = Paths.get(System.getProperty("integration.mailbox.directory"));
    @Autowired JdbcTemplate db;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired PasswordHasher passwords;
    @SpyBean ReservationDueService due;

    @DynamicPropertySource static void settings(DynamicPropertyRegistry registry) {
        if (!("jdbc:mysql://127.0.0.1:13306/fudan_reservation_email_it?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8".equals(System.getenv("SPRING_DATASOURCE_URL"))
                && "127.0.0.1".equals(System.getenv("BOOKING_EMAIL_HOST")) && "12525".equals(System.getenv("BOOKING_EMAIL_PORT"))
                && "127.0.0.1".equals(System.getenv("SPRING_REDIS_HOST")) && "16379".equals(System.getenv("SPRING_REDIS_PORT"))))
            throw new IllegalStateException("Scheduled email verification requires the owned database, Redis and loopback inbox");
        String prefix = "fudan:reservation:scheduled-email:" + UUID.randomUUID() + ":";
        registry.add("reservation.redis-key-prefix", () -> prefix);
    }

    @TestConfiguration static class TimeConfiguration {
        @Bean @Primary Clock scheduledMailClock() {
            return new Clock() {
                public ZoneId getZone() { return ZoneOffset.UTC; }
                public Clock withZone(ZoneId zone) { return Clock.fixed(instant(), zone); }
                public Instant instant() { return now.get(); }
            };
        }
    }

    private JsonNode send(MockHttpServletRequestBuilder request) throws Exception {
        return json.readTree(mvc.perform(request).andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsByteArray()).get("data");
    }

    @Test void deliversThreeScheduledMessagesAndReleasesTheSeatWithoutUserActivity() throws Exception {
        assertEquals(mailbox.getParent().resolve("mysql-data").toAbsolutePath().normalize(),
                Paths.get(db.queryForObject("SELECT @@datadir", String.class)).toAbsolutePath().normalize());
        String recipient = marker + "@example.invalid";
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('STUDENT',?,?,?,0)",
                marker, recipient, passwords.hash("Email-test-12345"));
        long account = db.queryForObject("SELECT id FROM login_account WHERE login_name=? AND account_type='STUDENT'", Long.class, marker);
        String token = null;
        try {
            db.update("INSERT INTO student_profile(account_id,name,department_id) SELECT ?,?,MIN(id) FROM department", account, marker);
            String login = json.createObjectNode().put("accountType", "STUDENT").put("loginName", marker).put("password", "Email-test-12345").toString();
            token = send(post("/api/v1/auth/sessions").contentType("application/json").content(login)).get("token").asText();
            long seat = db.queryForObject("SELECT MIN(s.id) FROM seat s JOIN study_room r ON r.id=s.study_room_id WHERE r.room_type='PUBLIC' "
                    + "AND r.resource_status='ENABLED' AND s.resource_status='ENABLED' AND r.open_hour<=10 AND r.close_hour>=11", Long.class);
            String input = json.createObjectNode().put("seatId", Long.toString(seat)).put("usageDate", "2031-05-06")
                    .put("startAt", START.toString()).put("endAt", START.plusSeconds(3600).toString()).toString();
            String id = send(post("/api/v1/student/reservations").header("Authorization", "Bearer " + token)
                    .header("Idempotency-Key", UUID.randomUUID().toString()).contentType("application/json").content(input)).get("id").asText();
            assertEquals(1, count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?", id));
            expectMessage(id, "BEFORE_REMINDER", -900, "预约到场提醒");
            expectMessage(id, "UNSIGNED_REMINDER", 600, "预约尚未签到");
            expectMessage(id, "NO_SHOW_CANCELLED", 900, "预约已取消并记录违约");
            Instant nextScan = START.plusSeconds(1800);
            now.set(nextScan);
            verify(due, timeout(5000).atLeast(2)).catchUp(nextScan);
            assertEquals("NO_SHOW", db.queryForObject("SELECT cancel_reason FROM reservation WHERE id=? AND status='CANCELLED'", String.class, id));
            assertEquals(0, count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?", id));
            assertEquals(1, count("SELECT COUNT(*) FROM violation_record WHERE reservation_id=?", id));
            assertEquals(3, count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?", id));
            assertEquals(3, receipts().size());
        } finally {
            if (token != null) mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization", "Bearer " + token));
            db.update("DELETE d FROM booking_email_delivery d JOIN mock_email m ON m.id=d.mock_email_id WHERE m.recipient_account_id=?", account);
            db.update("DELETE FROM mock_email WHERE recipient_account_id=?", account);
            for (String table : Arrays.asList("violation_record", "reservation_slot", "reservation"))
                db.update("DELETE r FROM " + table + " r JOIN student_profile s ON s.id=r.student_id WHERE s.account_id=?", account);
            db.update("DELETE FROM student_profile WHERE account_id=?", account);
            db.update("DELETE FROM login_account WHERE id=?", account);
        }
    }

    private int count(String sql, String id) { return db.queryForObject(sql, Integer.class, id); }

    private void expectMessage(String id, String template, int offsetSeconds, String subject) throws Exception {
        now.set(START.plusSeconds(offsetSeconds));
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        List<Long> accepted;
        do {
            accepted = db.queryForList("SELECT m.id FROM mock_email m JOIN booking_email_delivery d ON d.mock_email_id=m.id "
                    + "WHERE m.reservation_id=? AND m.template_code=? AND d.status='ACCEPTED' AND d.attempt_count=1", Long.class, id, template);
            if (!accepted.isEmpty()) break;
            Thread.sleep(30);
        } while (System.nanoTime() < deadline);
        assertEquals(1, accepted.size(), template);
        String messageId = "<booking-email-" + accepted.get(0) + "@reservation.local>";
        for (JsonNode item : receipts()) {
            if (!messageId.equals(item.path("messageId").asText())) continue;
            try (InputStream eml = Files.newInputStream(mailbox.resolve(item.get("filename").asText()))) {
                MimeMessage message = new MimeMessage(Session.getInstance(new Properties()), eml);
                assertEquals(subject, message.getSubject());
                assertEquals(marker + "@example.invalid", message.getAllRecipients()[0].toString());
                assertTrue(message.getContent().toString().contains(marker));
            }
            return;
        }
        fail("SMTP receipt missing for " + template);
    }

    private List<JsonNode> receipts() throws Exception {
        List<JsonNode> own = new ArrayList<>();
        URLConnection inbox = new URL("http://127.0.0.1:18025/index.json").openConnection();
        inbox.setConnectTimeout(3000);
        inbox.setReadTimeout(3000);
        try (InputStream index = inbox.getInputStream()) {
            for (JsonNode item : json.readTree(index))
                if ((marker + "@example.invalid").equals(item.path("recipients").path(0).asText())) own.add(item);
        }
        return own;
    }
}
