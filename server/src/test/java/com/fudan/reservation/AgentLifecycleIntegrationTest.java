package com.fudan.reservation;

import com.fasterxml.jackson.databind.*;
import com.fudan.reservation.security.PasswordHasher;
import com.fudan.reservation.service.reservation.ReservationDueService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.*;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.server.LocalServerPort;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.web.filter.OncePerRequestFilter;
import javax.servlet.*;
import javax.servlet.http.*;
import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.BooleanSupplier;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Real loopback HTTP + dedicated MySQL/Redis + actual @Scheduled scanner, with no production clock switch. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "reservation.scheduling-enabled=true","reservation.due-scan-delay=50","booking-email.enabled=false",
    "spring.datasource.hikari.connection-timeout=15000","spring.datasource.hikari.minimum-idle=0"})
@ActiveProfiles("local")
@Import(AgentLifecycleIntegrationTest.TestConfiguration.class)
@EnabledIfEnvironmentVariable(named="RUN_AGENT_M1_INTEGRATION",matches="true")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AgentLifecycleIntegrationTest {
    static {
        if("true".equals(System.getenv("RUN_AGENT_M1_INTEGRATION")) &&
            !("127.0.0.1".equals(System.getenv("DB_HOST")) &&
              (("23406".equals(System.getenv("DB_PORT"))&&"23479".equals(System.getenv("REDIS_PORT"))) || ("23306".equals(System.getenv("DB_PORT"))&&"26379".equals(System.getenv("REDIS_PORT")))) &&
              System.getenv("DB_NAME")!=null && System.getenv("DB_NAME").matches("fudan_reservation_[a-z0-9_]+_agent_it") &&
              "127.0.0.1".equals(System.getenv("REDIS_HOST")) &&
              System.getenv("DELIVERY_EXPECTED_DATADIR")!=null))throw new IllegalStateException("Dedicated agent test MySQL/Redis and explicit datadir required before context startup");
    }
    static final LocalDate DAY=LocalDate.of(2031,5,6);
    static Instant at(int hour){return DAY.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(hour).toInstant();}
    static final AtomicReference<Instant> NOW=new AtomicReference<>(at(8));
    static final AtomicInteger HTTP_CALLS=new AtomicInteger();
    static final String PREFIX="fudan:reservation:agent-it:"+UUID.randomUUID()+":";
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry){registry.add("reservation.redis-key-prefix",()->PREFIX);}
    @org.springframework.boot.test.context.TestConfiguration
    static class TestConfiguration {
        @Bean @Primary Clock controlledAgentClock(){return new Clock(){public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}public Instant instant(){return NOW.get();}};}
        @Bean FilterRegistrationBean<OncePerRequestFilter> countActualRequests(){return new FilterRegistrationBean<>(new OncePerRequestFilter(){protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain)throws ServletException,IOException{HTTP_CALLS.incrementAndGet();chain.doFilter(req,res);}});}
    }
    @Autowired JdbcTemplate db;@Autowired PasswordHasher passwords;@Autowired ObjectMapper json;
    @Autowired TestRestTemplate http;@Autowired Environment environment;
    @Autowired org.springframework.data.redis.core.StringRedisTemplate redis;
    @SpyBean ReservationDueService due;
    @SpyBean com.fudan.reservation.mapper.reservation.ReservationMapper reservationRows;
    @SpyBean com.fudan.reservation.mapper.account.AccountMapper accountRows;
    @SpyBean com.fudan.reservation.service.notification.BookingNotificationService bookingNotifications;
    @Autowired org.mybatis.spring.SqlSessionTemplate sqlSession;
    @SpyBean com.fudan.reservation.exception.GlobalExceptionHandler failures;
    @LocalServerPort int port;
    long account,student,room,seat;String token,marker;
    final Set<String> scannerThreads=ConcurrentHashMap.newKeySet();
    final AtomicReference<Throwable> storageFailure=new AtomicReference<>();
    @BeforeAll void verifyOwnedInstance(){assertEquals(Paths.get(System.getenv("DELIVERY_EXPECTED_DATADIR")).toAbsolutePath().normalize(),Paths.get(db.queryForObject("SELECT @@datadir",String.class)).toAbsolutePath().normalize());assertEquals(System.getenv("DB_PORT"),db.queryForObject("SELECT @@port",String.class));assertEquals(System.getenv("REDIS_PORT"),environment.getProperty("spring.redis.port"));assertTrue(environment.getProperty("spring.redis.url","").isEmpty());}
    @BeforeEach void setup()throws Exception {
        NOW.set(at(8));scannerThreads.clear();doAnswer(call->{scannerThreads.add(Thread.currentThread().getName());return call.callRealMethod();}).when(due).catchUp(any(Instant.class));
        storageFailure.set(null);doAnswer(call->{storageFailure.set(call.getArgument(0));return call.callRealMethod();}).when(failures).storageUnavailable(any(org.springframework.dao.DataAccessException.class),any(HttpServletRequest.class));
        marker="agent-it-"+UUID.randomUUID().toString().substring(0,8);long department=db.queryForObject("SELECT MIN(id) FROM department",Long.class);
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES('STUDENT',?,'agent@example.invalid',?,0)",marker,passwords.hash("Agent-test-12345"));account=db.queryForObject("SELECT id FROM login_account WHERE account_type='STUDENT' AND login_name=?",Long.class,marker);
        db.update("INSERT INTO student_profile(account_id,name,department_id) VALUES(?,'会话验证合成用户',?)",account,department);student=db.queryForObject("SELECT id FROM student_profile WHERE account_id=?",Long.class,account);
        db.update("INSERT INTO study_room(name,room_type,department_id,building_floor_id,location_description,open_hour,close_hour) VALUES(?,'DEPARTMENT',?,(SELECT MIN(id) FROM building_floor),'独立后台调度验证',0,24)",marker,department);room=db.queryForObject("SELECT id FROM study_room WHERE name=?",Long.class,marker);
        db.update("INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(?,'AGENT1',1,1,1)",room);seat=db.queryForObject("SELECT id FROM seat WHERE study_room_id=?",Long.class,room);
        token=call("POST","/auth/sessions",null,map("accountType","STUDENT","loginName",marker,"password","Agent-test-12345"),null).path("token").asText();assertFalse(token.isEmpty());
    }
    @AfterEach void cleanup()throws Exception {
        reset(reservationRows);reset(accountRows);
        com.fudan.reservation.service.notification.BookingNotificationService notificationSpy=org.springframework.test.util.AopTestUtils.getUltimateTargetObject(bookingNotifications);reset(notificationSpy);
        NOW.set(at(8));if(token!=null)call("DELETE","/auth/sessions/current",token,null,null);
        db.update("DELETE d FROM booking_email_delivery d JOIN mock_email m ON m.id=d.mock_email_id WHERE m.recipient_account_id=?",account);
        db.update("DELETE FROM mock_email WHERE recipient_account_id=?",account);db.update("DELETE FROM violation_record WHERE student_id=?",student);db.update("DELETE FROM reservation_slot WHERE student_id=?",student);db.update("DELETE FROM reservation WHERE student_id=?",student);db.update("DELETE FROM seat WHERE study_room_id=?",room);db.update("DELETE FROM study_room WHERE id=?",room);db.update("DELETE FROM student_profile WHERE account_id=?",account);db.update("DELETE FROM login_account WHERE id=?",account);
        Set<String> keys=redis.keys(PREFIX+"*");if(keys!=null&&!keys.isEmpty())redis.delete(keys);
    }
    Map<String,Object> map(Object... pairs){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)result.put(pairs[i].toString(),pairs[i+1]);return result;}
    JsonNode call(String method,String route,String bearer,Map<String,Object> body,String key)throws Exception {HttpHeaders headers=new HttpHeaders();if(bearer!=null)headers.setBearerAuth(bearer);headers.setContentType(MediaType.APPLICATION_JSON);if(key!=null)headers.set("Idempotency-Key",key);ResponseEntity<String> response=http.exchange("http://127.0.0.1:"+port+"/api/v1"+route,HttpMethod.valueOf(method),new HttpEntity<>(body,headers),String.class);Throwable problem=storageFailure.get();while(problem!=null&&problem.getCause()!=null)problem=problem.getCause();String diagnostic=problem==null?"":problem.getClass().getSimpleName()+(problem instanceof java.sql.SQLException?"/"+((java.sql.SQLException)problem).getSQLState()+"/"+((java.sql.SQLException)problem).getErrorCode():"");assertTrue(response.getStatusCode().is2xxSuccessful(),"Public HTTP request failed: "+method+" "+route+" "+response.getStatusCodeValue()+" "+diagnostic);JsonNode result=json.readTree(response.getBody());assertEquals(0,result.path("code").asInt());return result.path("data");}
    JsonNode create(String seatId,LocalDate date,int start,int end)throws Exception {return call("POST","/student/reservations",token,map("seatId",seatId,"usageDate",date.toString(),"startAt",date.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(start).toInstant().toString(),"endAt",date.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(end).toInstant().toString()),UUID.randomUUID().toString());}
    void await(BooleanSupplier condition)throws Exception {long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);while(!condition.getAsBoolean()&&System.nanoTime()<end)Thread.sleep(30);assertTrue(condition.getAsBoolean(),"Actual scheduled transition did not appear");}
    int count(String query,Object...args){return db.queryForObject(query,Integer.class,args);}
    @Test void historyRecordReusesTheSameSeatIntoANewSuccessfulOrder()throws Exception {
        JsonNode original=create(Long.toString(seat),DAY,10,11);String id=original.path("id").asText();NOW.set(at(10));String code=call("GET","/display/rooms/"+room,null,null,null).path("code").asText();call("POST","/student/reservations/"+id+"/sign-ins",token,map("code",code),null);NOW.set(at(11));await(()->"COMPLETED".equals(db.queryForObject("SELECT status FROM reservation WHERE id=?",String.class,id)));
        JsonNode history=call("GET","/student/reservations?scope=HISTORY&pageNo=1&pageSize=20",token,null,null);JsonNode saved=null;for(JsonNode row:history.path("items"))if(id.equals(row.path("id").asText()))saved=row;assertNotNull(saved);assertEquals("COMPLETED",saved.path("status").asText());
        JsonNode next=create(saved.path("seatId").asText(),DAY.plusDays(1),10,11);assertNotEquals(id,next.path("id").asText());assertEquals(saved.path("seatId").asText(),next.path("seatId").asText());assertEquals("RESERVED",next.path("status").asText());assertEquals(0,count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?",id));assertEquals(1,count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?",next.path("id").asText()));
    }
    @Test void actualSchedulerRemindsAndCancelsNoShowWithoutAnyUserHttpRequest()throws Exception {
        String id=create(Long.toString(seat),DAY,10,11).path("id").asText();int afterCreate=HTTP_CALLS.get();scannerThreads.clear();NOW.set(at(10).minusSeconds(900));await(()->count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'",id)==1);
        NOW.set(at(10).plusSeconds(600));await(()->count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='UNSIGNED_REMINDER'",id)==1);NOW.set(at(10).plusSeconds(900));await(()->"CANCELLED".equals(db.queryForObject("SELECT status FROM reservation WHERE id=?",String.class,id)));
        assertEquals(afterCreate,HTTP_CALLS.get(),"No HTTP request may trigger the transitions under test");assertTrue(scannerThreads.stream().anyMatch(name->name.startsWith("scheduling-")));assertEquals("NO_SHOW",db.queryForObject("SELECT cancel_reason FROM reservation WHERE id=?",String.class,id));assertEquals(at(10).plusSeconds(900),db.queryForObject("SELECT cancelled_at FROM reservation WHERE id=?",java.sql.Timestamp.class,id).toInstant());assertEquals(0,count("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?",id));assertEquals(1,count("SELECT COUNT(*) FROM violation_record WHERE reservation_id=?",id));assertEquals(3,count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",id));Thread.sleep(200);assertEquals(3,count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",id));assertEquals(1,count("SELECT COUNT(*) FROM violation_record WHERE reservation_id=?",id));
    }
    @Test void scheduledScanAndSignInSeeTheSameCommittedReminderAfterAccountLockWait()throws Exception {
        String id=create(Long.toString(seat),DAY,10,11).path("id").asText();CountDownLatch readAccount=new CountDownLatch(1),resume=new CountDownLatch(1),finished=new CountDownLatch(1),notificationWritten=new CountDownLatch(1),commitWinner=new CountDownLatch(1),lockAttempt=new CountDownLatch(1),lockObtained=new CountDownLatch(1);AtomicBoolean armed=new AtomicBoolean(true);AtomicInteger scannerFailures=new AtomicInteger();AtomicReference<String> pausedThread=new AtomicReference<>();ThreadLocal<Instant> scanTime=new ThreadLocal<>();
        // Fresh MyBatis proxies retain the exact production SQL and Spring-bound connection while adding barriers.
        com.fudan.reservation.mapper.reservation.ReservationMapper rawReservations=sqlSession.getMapper(com.fudan.reservation.mapper.reservation.ReservationMapper.class);
        com.fudan.reservation.mapper.account.AccountMapper rawAccounts=sqlSession.getMapper(com.fudan.reservation.mapper.account.AccountMapper.class);
        doAnswer(call->{scanTime.set(call.getArgument(0));try{return call.callRealMethod();}catch(RuntimeException failure){scannerFailures.incrementAndGet();throw failure;}finally{scanTime.remove();if(Thread.currentThread().getName().equals(pausedThread.get()))finished.countDown();}}).when(due).catchUp(any(Instant.class));
        doAnswer(call->{Object value=rawReservations.accountId(call.getArgument(0));Instant tick=scanTime.get();if(tick!=null&&!tick.isBefore(at(10).minusSeconds(900))&&((Long)call.getArgument(0))==student&&armed.compareAndSet(true,false)){pausedThread.set(Thread.currentThread().getName());readAccount.countDown();if(!resume.await(10,TimeUnit.SECONDS))throw new IllegalStateException("Controlled scan barrier timed out");}return value;}).when(reservationRows).accountId(anyLong());
        doAnswer(call->{boolean scanner=Thread.currentThread().getName().equals(pausedThread.get());if(scanner)lockAttempt.countDown();Object value=rawAccounts.lock(call.getArgument(0));if(scanner)lockObtained.countDown();return value;}).when(accountRows).lock(anyLong());
        com.fudan.reservation.service.notification.BookingNotificationService notificationSpy=org.springframework.test.util.AopTestUtils.getUltimateTargetObject(bookingNotifications);
        doAnswer(call->{Object value=call.callRealMethod();if(Thread.currentThread().getName().contains("exec-")&&"BEFORE_REMINDER".equals(call.getArgument(1))){notificationWritten.countDown();if(!commitWinner.await(10,TimeUnit.SECONDS))throw new IllegalStateException("Controlled notification barrier timed out");}return value;}).when(notificationSpy).send(any(com.fudan.reservation.entity.reservation.Reservation.class),anyString(),any(Instant.class));
        NOW.set(at(10).minusSeconds(900));assertTrue(readAccount.await(10,TimeUnit.SECONDS));
        ExecutorService executor=Executors.newSingleThreadExecutor();try {String code=call("GET","/display/rooms/"+room,null,null,null).path("code").asText();Future<JsonNode> signed=executor.submit(()->call("POST","/student/reservations/"+id+"/sign-ins",token,map("code",code),null));assertTrue(notificationWritten.await(10,TimeUnit.SECONDS));resume.countDown();assertTrue(lockAttempt.await(10,TimeUnit.SECONDS));assertFalse(lockObtained.await(200,TimeUnit.MILLISECONDS),"The scheduled scanner must really wait for the HTTP transaction's account lock");commitWinner.countDown();assertEquals("SIGNED",signed.get(10,TimeUnit.SECONDS).path("status").asText());}finally{resume.countDown();commitWinner.countDown();executor.shutdownNow();}
        assertTrue(finished.await(10,TimeUnit.SECONDS));assertEquals(0,scannerFailures.get(),"A waiting scheduled scan must read the already committed reminder rather than insert it again");assertEquals(1,count("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'",id));assertEquals("SIGNED",db.queryForObject("SELECT status FROM reservation WHERE id=?",String.class,id));
    }
}
