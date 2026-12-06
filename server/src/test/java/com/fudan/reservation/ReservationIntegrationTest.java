package com.fudan.reservation;

import com.fasterxml.jackson.databind.*;
import com.fudan.reservation.security.PasswordHasher;
import com.fudan.reservation.mapper.notification.MockEmailMapper;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.service.reservation.ReservationDueService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest
@Import(IsolatedIntegrationTestConfiguration.class)
@ContextConfiguration(initializers=IsolatedIntegrationTestConfiguration.class)
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named="RUN_RESERVATION_INTEGRATION",matches="true")
class ReservationIntegrationTest extends ReservationPolicyFixture {
    static final String PREFIX="fudan:reservation:booking-tests:"+UUID.randomUUID()+":";
    @DynamicPropertySource static void settings(DynamicPropertyRegistry registry) {
        registry.add("reservation.redis-key-prefix",()->PREFIX);
        registry.add("reservation.scheduling-enabled",()->"false");
    }
    @Autowired MockMvc mvc;@Autowired ObjectMapper json;
    @Autowired PasswordHasher passwords;@Autowired StringRedisTemplate redis;
    @Autowired ReservationDueService due;
    @MockBean Clock clock;
    @SpyBean MockEmailMapper mail;
    @SpyBean ReservationMapper mapper;
    volatile Instant now;
    long adminId,a1,a2,s1,s2,room,seat1,seat2,otherRoom,otherSeat,department;
    String admin,t1,t2,marker;
    final List<String> tokens=new ArrayList<>();
    final LocalDate day=LocalDate.of(2031,5,6);
    Instant at(int hour) {return day.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(hour).toInstant();}
    @BeforeEach void setup() throws Exception {
        // 原预约回归保留宽时长前置；全局默认4与调参边界由专门的参数集成测试验证。
        db.update("UPDATE reservation_policy SET max_single_hours=24 WHERE policy_key='GLOBAL'");
        now=at(8);when(clock.instant()).thenAnswer(i->now);when(clock.getZone()).thenReturn(ZoneOffset.UTC);
        marker="it-book-"+UUID.randomUUID().toString().substring(0,8);
        department=db.queryForObject("SELECT MIN(id) FROM department",Long.class);
        String hash=passwords.hash("fudan123");
        adminId=account("ADMIN",marker+"a",hash);a1=account("STUDENT",marker+"1",hash);a2=account("STUDENT",marker+"2",hash);
        s1=student(a1);s2=student(a2);room=room("room",department);otherRoom=room("lab",department);
        seat1=seat(room,"A101",1);seat2=seat(room,"A102",2);otherSeat=seat(otherRoom,"LAB1",1);
        admin=login("ADMIN",marker+"a");t1=login("STUDENT",marker+"1");t2=login("STUDENT",marker+"2");
    }
    long account(String type,String name,String hash) {
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES(?,?,'booking@example.edu',?,0)",type,name,hash);
        long id=db.queryForObject("SELECT id FROM login_account WHERE account_type=? AND login_name=?",Long.class,type,name);
        if("ADMIN".equals(type)) db.update("INSERT INTO management_account_role(account_id,role_id) SELECT ?,id FROM management_role WHERE code='SYSTEM_ADMIN'",id);
        return id;
    }
    long student(long account) {db.update("INSERT INTO student_profile(account_id,name,department_id) VALUES(?,'预约测试',?)",account,department);return db.queryForObject("SELECT id FROM student_profile WHERE account_id=?",Long.class,account);}
    long room(String suffix,long dep) {db.update("INSERT INTO study_room(name,room_type,department_id,building_floor_id,location_description,open_hour,close_hour) VALUES(?,'DEPARTMENT',?,(SELECT MIN(id) FROM building_floor),'实验室',0,24)",marker+suffix,dep);return db.queryForObject("SELECT id FROM study_room WHERE name=?",Long.class,marker+suffix);}
    long seat(long room,String code,int column) {db.update("INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(?,?,1,?,?)",room,code,column,column==1);return db.queryForObject("SELECT id FROM seat WHERE study_room_id=? AND seat_code=?",Long.class,room,code);}
    @AfterEach void cleanup() throws Exception {
        reset(mail,mapper);
        for(String token:tokens) mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+token));
        db.update("DELETE FROM suspension_basis WHERE reservation_suspension_id IN (SELECT id FROM reservation_suspension WHERE student_id IN (?,?))",s1,s2);
        db.update("DELETE FROM reservation_suspension WHERE student_id IN (?,?)",s1,s2);
        db.update("DELETE FROM violation_record WHERE student_id IN (?,?)",s1,s2);
        db.update("DELETE FROM mock_email WHERE recipient_account_id IN (?,?,?)",adminId,a1,a2);
        db.update("DELETE FROM reservation_slot WHERE student_id IN (?,?)",s1,s2);
        db.update("DELETE FROM reservation WHERE student_id IN (?,?)",s1,s2);
        db.update("DELETE FROM seat WHERE study_room_id IN (?,?)",room,otherRoom);
        db.update("DELETE FROM study_room WHERE id IN (?,?)",room,otherRoom);
        db.update("DELETE FROM student_profile WHERE id IN (?,?)",s1,s2);
        db.update("DELETE FROM management_account_role WHERE account_id IN (?,?,?)",adminId,a1,a2);
        db.update("DELETE FROM login_account WHERE id IN (?,?,?)",adminId,a1,a2);
        Set<String> keys=redis.keys(PREFIX+"*");if(keys!=null&&!keys.isEmpty())redis.delete(keys);
    }
    String input(Object... args) throws Exception {Map<String,Object> data=new LinkedHashMap<>();for(int i=0;i<args.length;i+=2)data.put(args[i].toString(),args[i+1]);return json.writeValueAsString(data);}
    JsonNode body(MvcResult r) throws Exception {return json.readTree(r.getResponse().getContentAsByteArray());}
    JsonNode data(MvcResult r) throws Exception {return body(r).path("data");}
    MvcResult request(MockHttpServletRequestBuilder r,String token) throws Exception {if(token!=null)r.header("Authorization","Bearer "+token);return mvc.perform(r).andReturn();}
    MvcResult getAs(String path,String token) throws Exception {return request(get("/api/v1"+path),token);}
    MvcResult action(String path,String content,String token) throws Exception {return request(post("/api/v1"+path).contentType(MediaType.APPLICATION_JSON).content(content),token);}
    String login(String type,String name) throws Exception {MvcResult r=action("/auth/sessions",input("accountType",type,"loginName",name,"password","fudan123"),null);assertEquals(200,r.getResponse().getStatus());String token=data(r).path("token").asText();tokens.add(token);return token;}
    MvcResult create(long seat,int start,int end,String key,String token) throws Exception {return request(post("/api/v1/student/reservations").header("Idempotency-Key",key).contentType(MediaType.APPLICATION_JSON).content(input("seatId",Long.toString(seat),"usageDate",day.toString(),"startAt",at(start).toString(),"endAt",at(end).toString())),token);}
    String create(long seat,int start,int end,String token) throws Exception {MvcResult r=create(seat,start,end,UUID.randomUUID().toString(),token);assertEquals(201,r.getResponse().getStatus(),body(r).toString());return data(r).path("id").asText();}
    String interval(int start,int end) {return "usageDate="+day+"&startAt="+at(start)+"&endAt="+at(end);}
    void catchup() {due.catchUpFor(s1,null,now);due.catchUpFor(s2,null,now);}
    @Test void calendarAndTimeOptionsFollowActualDateWindowAndWholeFutureHours() throws Exception {
        now=at(7).plusSeconds(59*60);assertEquals(2,data(getAs("/student/reservation-calendar",t1)).path("availableDates").size());
        now=at(8);assertEquals(3,data(getAs("/student/reservation-calendar",t1)).path("availableDates").size());
        now=at(10).plusSeconds(300);JsonNode opts=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=11",t1));
        assertEquals(11,opts.path("startHours").get(0).asInt());assertEquals(24,opts.path("endHours").get(opts.path("endHours").size()-1).asInt());
        assertEquals(409,getAs("/student/rooms/"+room+"/seat-map?"+interval(10,12),t1).getResponse().getStatus());
        assertEquals(400,getAs("/student/rooms/"+room+"/time-options?usageDate=2031-02-30",t1).getResponse().getStatus());
    }
    @Test void longReservationsAndAdjacentCrossRoomIntervalsHaveNoDurationLimit() throws Exception {
        String id=create(seat1,9,20,t1);create(otherSeat,20,24,t1);
        assertEquals(15,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        assertEquals(409,create(seat2,19,21,UUID.randomUUID().toString(),t1).getResponse().getStatus());
        assertEquals(13002,body(create(seat2,19,21,UUID.randomUUID().toString(),t1)).path("code").asInt());
        assertFalse(data(getAs("/student/reservations/"+id,t1)).has("requestKeyHash"));
    }
    @Test void idempotencyReplaysOriginalAfterCancellationAndPasswordRestriction() throws Exception {
        String key=UUID.randomUUID().toString();MvcResult first=create(seat1,10,12,key.toUpperCase(),t1);assertEquals(201,first.getResponse().getStatus());
        String id=data(first).path("id").asText();assertEquals(200,create(seat1,10,12,key,t1).getResponse().getStatus());
        assertEquals(409,create(seat2,10,12,key,t1).getResponse().getStatus());
        action("/student/reservations/"+id+"/cancellations","",t1);
        db.update("UPDATE login_account SET must_change_password=1 WHERE id=?",a1);
        JsonNode replay=data(create(seat1,10,12,key,t1));assertEquals("CANCELLED",replay.path("status").asText());
        assertEquals(403,create(seat1,10,12,UUID.randomUUID().toString(),t1).getResponse().getStatus());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
    }
    @Test void concurrentSameSeatAndSameStudentHaveSingleWinners() throws Exception {
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start=new CountDownLatch(1);
            Future<MvcResult> a=pool.submit(()->{start.await();return create(seat1,10,12,UUID.randomUUID().toString(),t1);});
            Future<MvcResult> b=pool.submit(()->{start.await();return create(seat1,10,12,UUID.randomUUID().toString(),t2);});
            start.countDown();List<Integer> codes=Arrays.asList(a.get().getResponse().getStatus(),b.get().getResponse().getStatus());assertTrue(codes.contains(201));assertTrue(codes.contains(409));
            CountDownLatch same=new CountDownLatch(1);
            Future<MvcResult> c=pool.submit(()->{same.await();return create(seat2,13,15,UUID.randomUUID().toString(),t1);});
            Future<MvcResult> d=pool.submit(()->{same.await();return create(otherSeat,13,15,UUID.randomUUID().toString(),t1);});
            same.countDown();codes=Arrays.asList(c.get().getResponse().getStatus(),d.get().getResponse().getStatus());assertTrue(codes.contains(201));assertTrue(codes.contains(409));
        } finally {pool.shutdownNow();}
    }
    @Test void seatMapKeepsCoordinatesAndTimeOptionsNeverStitchDifferentSeats() throws Exception {
        create(seat1,12,14,t2);create(seat2,10,12,t2);
        JsonNode opts=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=10",t1));
        assertEquals(12,opts.path("endHours").get(opts.path("endHours").size()-1).asInt());
        JsonNode map=data(getAs("/student/rooms/"+room+"/seat-map?"+interval(10,12)+"&hasPower=true",t1));
        assertEquals(2,map.path("seats").size());assertEquals("FREE",map.path("seats").get(0).path("availability").asText());assertEquals("UNAVAILABLE",map.path("seats").get(1).path("availability").asText());
        assertEquals(2,map.path("seats").get(1).path("columnNo").asInt());
        String text=map.toString();assertFalse(text.contains("studentId"));assertFalse(text.contains("loginName"));
    }
    @Test void batchTimeOptionsUseOneSetOfReadsForTwelveRoomsAndRespectChangesInAccess() throws Exception {
        db.update("INSERT INTO building_floor(building_id,floor_label) SELECT MIN(id),? FROM building",marker);
        long floor = db.queryForObject("SELECT id FROM building_floor WHERE floor_label=?",Long.class,marker);
        List<Long> roomIds = new ArrayList<>(Arrays.asList(room,otherRoom));
        String range = "/student/room-time-options?buildingFloorId="+floor+"&usageDate="+day+"&startHour=10&hasPower=true";
        try {
            for (int n=2; n<12; n++) {
                long added = room("batch"+n, department);
                roomIds.add(added);
                seat(added,"batch"+n,1);
            }
            for (long id : roomIds) db.update("UPDATE study_room SET building_floor_id=?,open_hour=10,close_hour=12 WHERE id=?",floor,id);
            db.update("UPDATE study_room SET close_hour=16 WHERE id=?",otherRoom);
            create(seat1,11,12,t2);
            create(otherSeat,13,14,t1);
            SortedSet<Integer> starts = new TreeSet<>(), ends = new TreeSet<>();
            for (long id : roomIds) {
                JsonNode single = data(getAs("/student/rooms/"+id+"/time-options?usageDate="+day+"&startHour=10&hasPower=true",t1));
                single.path("startHours").forEach(value -> starts.add(value.asInt()));
                single.path("endHours").forEach(value -> ends.add(value.asInt()));
            }
            clearInvocations(mapper);
            MvcResult found = getAs(range,t1);
            assertEquals(200,found.getResponse().getStatus());
            JsonNode batch = data(found);
            assertEquals(json.valueToTree(starts),batch.path("startHours"));
            assertEquals(json.valueToTree(ends),batch.path("endHours"));
            assertEquals(json.valueToTree(Arrays.asList(11,12,13)),batch.path("endHours"));
            verify(mapper,times(1)).seats(argThat(ids -> ids.size()==12));
            verify(mapper,times(1)).occupied(argThat(ids -> ids.size()==12),eq(s1),eq(at(0)),eq(at(24)));
            verifyNoMoreInteractions(mapper);
            db.update("INSERT INTO room_maintenance_source(study_room_id,work_order_id,source_module,state,started_at) VALUES(?,?,'M3','IN_REPAIR',?)",otherRoom,marker,Timestamp.from(now));
            assertEquals(json.valueToTree(Arrays.asList(11,12)),data(getAs(range,t1)).path("endHours"));
            db.update("DELETE FROM room_maintenance_source WHERE work_order_id=?",marker);
            long foreign = db.queryForObject("SELECT MAX(id) FROM department",Long.class);
            db.update("UPDATE study_room SET department_id=? WHERE id=?",foreign,otherRoom);
            assertEquals(json.valueToTree(Arrays.asList(11,12)),data(getAs(range,t1)).path("endHours"));
            assertEquals(404,getAs(range+"&studyRoomId="+otherRoom,t1).getResponse().getStatus());
            assertEquals(400,getAs("/student/room-time-options?usageDate="+day+"&startHour=24",t1).getResponse().getStatus());
        } finally {
            db.update("DELETE FROM room_maintenance_source WHERE work_order_id=?",marker);
            for (long id : roomIds.subList(2,roomIds.size())) {
                db.update("DELETE FROM seat WHERE study_room_id=?",id);
                db.update("DELETE FROM study_room WHERE id=?",id);
            }
            db.update("DELETE FROM building_floor WHERE id=?",floor);
        }
    }
    @Test void foreignDepartmentAndStudentHistoryAreNeverExposed() throws Exception {
        long other=db.queryForObject("SELECT MAX(id) FROM department",Long.class);db.update("UPDATE study_room SET department_id=? WHERE id=?",other,otherRoom);
        assertEquals(404,getAs("/student/rooms/"+otherRoom+"/time-options?usageDate="+day,t1).getResponse().getStatus());
        assertEquals(404,create(otherSeat,10,11,UUID.randomUUID().toString(),t1).getResponse().getStatus());
        String id=create(seat1,10,11,t1);assertEquals(404,getAs("/student/reservations/"+id,t2).getResponse().getStatus());
        assertEquals(403,getAs("/admin/reservations",t1).getResponse().getStatus());
        assertEquals(401,getAs("/student/reservations",null).getResponse().getStatus());
    }
    @Test void earlySignCancellationPreservesSignFactAndReleasesOnlyOwnSlots() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).minusSeconds(900);
        String code=data(getAs("/display/rooms/"+room,null)).path("code").asText();
        assertEquals(200,action("/student/reservations/"+id+"/sign-ins",input("code",code),t1).getResponse().getStatus());
        JsonNode cancelled=data(action("/student/reservations/"+id+"/cancellations","",t1));assertEquals("CANCELLED",cancelled.path("status").asText());assertFalse(cancelled.path("signedAt").isNull());
        assertEquals(cancelled.path("cancelledAt"),data(action("/student/reservations/"+id+"/cancellations","",t1)).path("cancelledAt"));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
    }
    @Test void signInHasStrictDeadlineHourlyCodesAndPerReservationCooldown() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).minusSeconds(901);assertEquals(409,action("/student/reservations/"+id+"/sign-ins",input("code","000000"),t1).getResponse().getStatus());
        now=at(10).minusSeconds(900);String old=data(getAs("/display/rooms/"+room,null)).path("code").asText();
        String wrong=old.equals("000000")?"999999":"000000";
        for(int i=0;i<4;i++)assertEquals(400,action("/student/reservations/"+id+"/sign-ins",input("code",wrong),t1).getResponse().getStatus());
        assertEquals(429,action("/student/reservations/"+id+"/sign-ins",input("code",wrong),t1).getResponse().getStatus());
        assertEquals(429,action("/student/reservations/"+id+"/sign-ins",input("code",old),t1).getResponse().getStatus());
        Set<String> cooldown=redis.keys(PREFIX+"signin:attempt:"+s1+":"+id+":cooldown");redis.delete(cooldown);
        now=at(10);String current=data(getAs("/display/rooms/"+room,null)).path("code").asText();assertNotEquals(old,current);
        assertEquals(400,action("/student/reservations/"+id+"/sign-ins",input("code",old),t1).getResponse().getStatus());
        assertEquals(200,action("/student/reservations/"+id+"/sign-ins",input("code",current),t1).getResponse().getStatus());
        assertEquals(409,action("/student/reservations/"+id+"/cancellations","",t1).getResponse().getStatus());
    }
    @Test void catchupRetainsOriginalReminderDeadlineViolationAndSingleEffects() throws Exception {
        String id=create(seat1,10,13,t1);now=at(14);catchup();catchup();
        JsonNode record=data(getAs("/student/reservations/"+id,t1));assertEquals("CANCELLED",record.path("status").asText());assertEquals(at(10).plusSeconds(900).toEpochMilli(),Instant.parse(record.path("cancelledAt").asText()).toEpochMilli());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=?",Integer.class,s1));
        assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",Integer.class,Long.parseLong(id)));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        assertEquals(409,action("/student/reservations/"+id+"/sign-ins",input("code","123456"),t1).getResponse().getStatus());
    }
    @Test void consecutiveSameSeatAutomaticallySignsBeforePreviousCompletion() throws Exception {
        String first=create(seat1,10,11,t1),second=create(seat1,11,12,t1),changed=create(seat2,12,13,t1);
        now=at(10).minusSeconds(600);String code=data(getAs("/display/rooms/"+room,null)).path("code").asText();action("/student/reservations/"+first+"/sign-ins",input("code",code),t1);
        now=at(11);catchup();JsonNode next=data(getAs("/student/reservations/"+second,t1));assertEquals("SIGNED",next.path("status").asText());assertEquals("AUTO",next.path("signInSource").asText());
        assertEquals("COMPLETED",data(getAs("/student/reservations/"+first,t1)).path("status").asText());
        now=at(12);catchup();assertEquals("RESERVED",data(getAs("/student/reservations/"+changed,t1)).path("status").asText());
        now=at(13);catchup();assertEquals("CANCELLED",data(getAs("/student/reservations/"+changed,t1)).path("status").asText());
    }
    @Test void failedNewBookingDoesNotRollbackThirdViolationCatchup() throws Exception {
        create(seat1,9,10,t1);create(seat1,10,11,t1);create(seat1,11,12,t1);
        now=at(11).plusSeconds(900);
        MvcResult rejected=create(seat1,12,14,UUID.randomUUID().toString(),t1);assertEquals(403,rejected.getResponse().getStatus());assertEquals(13005,body(rejected).path("code").asInt());
        assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=?",Integer.class,s1));
        assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=? AND status='CANCELLED'",Integer.class,s1));
        JsonNode restriction=data(getAs("/student/reservation-restriction",t1));assertTrue(restriction.path("isSuspended").asBoolean());
        assertEquals(at(11).plusSeconds(900).plus(Duration.ofDays(7)).toEpochMilli(),Instant.parse(restriction.path("suspendedUntil").asText()).toEpochMilli());
        assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM suspension_basis WHERE reservation_suspension_id IN (SELECT id FROM reservation_suspension WHERE student_id=?)",Integer.class,s1));
    }
    @Test void failedTimeoutNotificationRollsBackItsWholeNode() throws Exception {
        String id=create(seat1,10,12,t1);now=at(10).plusSeconds(600);catchup();
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture")).when(mail).insertBooking(anyLong(),anyString(),anyLong(),eq("NO_SHOW_CANCELLED"),anyString(),anyString(),any(byte[].class),any(Instant.class));
        now=at(11);assertThrows(RuntimeException.class,this::catchup);
        assertEquals("RESERVED",data(getAs("/student/reservations/"+id,t1)).path("status").asText());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=?",Integer.class,s1));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        reset(mail);catchup();assertEquals("CANCELLED",data(getAs("/student/reservations/"+id,t1)).path("status").asText());
    }
    @Test void partialSlotWriteFailureRollsBackReservationAndSlots() throws Exception {
        doAnswer(invocation->{
            List<Instant> hours=invocation.getArgument(3);
            db.update("INSERT INTO reservation_slot(reservation_id,student_id,seat_id,slot_start_at) VALUES(?,?,?,?)",invocation.getArgument(0),invocation.getArgument(1),invocation.getArgument(2),Timestamp.from(hours.get(0)));
            throw new org.springframework.dao.DataAccessResourceFailureException("fixture");
        }).when(mapper).allocate(anyLong(),anyLong(),anyLong(),anyList());
        assertEquals(500,create(seat1,10,12,UUID.randomUUID().toString(),t1).getResponse().getStatus());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=?",Integer.class,s1));assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
    }
    @Test void displayClosesAtBoundaryAndAdminSearchFiltersBeforePagination() throws Exception {
        db.update("UPDATE study_room SET open_hour=9,close_hour=18 WHERE id=?",room);
        MvcResult closed=getAs("/display/rooms/"+room,null);assertEquals("no-store",closed.getResponse().getHeader("Cache-Control"));assertTrue(data(closed).path("code").isNull());assertEquals("已闭门，不可预约",data(closed).path("message").asText());
        now=at(9);assertTrue(data(getAs("/display/rooms/"+room,null)).path("code").asText().matches("[0-9]{6}"));
        db.update("UPDATE login_account SET login_name=? WHERE id=?",("search-"+UUID.randomUUID().toString().replace("-","").substring(0,12)).replace('0','a').replace('1','b').replace('2','c').replace('3','d').replace('4','e').replace('5','f').replace('6','g').replace('7','h').replace('8','i').replace('9','j'),a1);
        db.update("UPDATE seat SET seat_code='SEAT-ALPHA' WHERE id=?",seat1);
        String first=create(seat1,10,11,t1);create(seat1,12,13,t1);
        // 数字还可能包含匹配其他座位号，不能假定共享库的全校搜索只返回该ID。
        JsonNode result=data(getAs("/admin/reservations?keyword="+first+"&studyRoomId="+room+"&pageSize=1",admin));assertEquals(1,result.path("total").asInt());assertEquals(first,result.path("items").get(0).path("id").asText());
        db.update("UPDATE seat SET seat_code=? WHERE id=?","PREFIX-"+first,otherSeat);
        create(otherSeat,10,11,t2);
        assertTrue(data(getAs("/admin/reservations?keyword="+first+"&pageSize=1",admin)).path("total").asInt()>=2);
        assertEquals(1,data(getAs("/admin/reservations?keyword="+first+"&studyRoomId="+otherRoom+"&pageSize=1",admin)).path("total").asInt());
        assertEquals(1,data(getAs("/student/reservations?pageSize=1",t1)).path("items").size());assertFalse(data(getAs("/student/reservations",t1)).toString().contains("studentName"));
        now=at(18);assertTrue(data(getAs("/display/rooms/"+room,null)).path("code").isNull());
        // GET查询不会补齐预约或生成任何通知。
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=? AND status='RESERVED'",Integer.class,s1));
    }
    @Test void protocolValidationRejectsExtraFieldsOffsetsAndInvalidQueryBoolean() throws Exception {
        String key=UUID.randomUUID().toString();
        String valid=input("seatId",Long.toString(seat1),"usageDate",day.toString(),"startAt",at(10).toString().replace("Z",".000Z"),"endAt",at(11).toString());
        MvcResult first=request(post("/api/v1/student/reservations").header("Idempotency-Key",key).contentType(MediaType.APPLICATION_JSON).content(valid),t1);assertEquals(201,first.getResponse().getStatus());
        String id=data(first).path("id").asText();
        assertEquals(200,create(seat1,10,11,key,t1).getResponse().getStatus());
        assertEquals(400,request(post("/api/v1/student/reservations").header("Idempotency-Key",UUID.randomUUID().toString()).contentType(MediaType.APPLICATION_JSON).content(valid.replace("Z", "+00:00")),t1).getResponse().getStatus());
        assertEquals(400,request(post("/api/v1/student/reservations").header("Idempotency-Key",key).contentType(MediaType.APPLICATION_JSON).content(valid.replace("{","{\"studentId\":\"1\",")),t1).getResponse().getStatus());
        assertEquals(400,create(seat2,12,13,"not-a-uuid",t1).getResponse().getStatus());
        assertEquals(400,getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&hasPower=1",t1).getResponse().getStatus());
        assertEquals(400,action("/student/reservations/"+id+"/cancellations","{}",t1).getResponse().getStatus());
    }
    @Test void beforeReminderOnlyOccursWhenCreationIsNoLaterThanNode() throws Exception {
        now=at(10).minusSeconds(600);String late=create(seat1,10,11,t1);
        now=at(10).plusSeconds(600);catchup();
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'",Integer.class,Long.parseLong(late)));
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='UNSIGNED_REMINDER'",Integer.class,Long.parseLong(late)));
        now=at(12).minusSeconds(900);String exact=create(seat2,12,13,t1);
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'",Integer.class,Long.parseLong(exact)));
        catchup();assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=? AND template_code='BEFORE_REMINDER'",Integer.class,Long.parseLong(exact)));
    }
    @Test void concurrentSameKeyReturnsOneCreationAndOneReplay() throws Exception {
        String key=UUID.randomUUID().toString();ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch start=new CountDownLatch(1);
        try {
            Future<MvcResult> a=pool.submit(()->{start.await();return create(seat1,10,12,key,t1);});
            Future<MvcResult> b=pool.submit(()->{start.await();return create(seat1,10,12,key,t1);});start.countDown();
            MvcResult first=a.get(),second=b.get();List<Integer> statuses=Arrays.asList(first.getResponse().getStatus(),second.getResponse().getStatus());assertTrue(statuses.contains(201));assertTrue(statuses.contains(200));assertEquals(data(first).path("id"),data(second).path("id"));
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=?",Integer.class,s1));
        } finally {pool.shutdownNow();}
    }

}
