package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.test.web.servlet.MvcResult;
import java.sql.Timestamp;
import java.time.*;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** 用自建学生及资源验证实际MySQL聚合，并继承预约闭环回归。 */
@EnabledIfEnvironmentVariable(named="RUN_STATISTICS_INTEGRATION", matches="true")
class StatisticsIntegrationTest extends ReservationIntegrationTest {
    long fixture(LocalDate date,int start,int end,long targetRoom,long seat,String state,String source,Instant cancelled,String reason) {
        Instant begin=date.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(start).toInstant();
        Instant finish=date.atStartOfDay(ZoneId.of("Asia/Shanghai")).plusHours(end).toInstant();
        String key=UUID.randomUUID().toString();
        db.update("INSERT INTO reservation(student_id,study_room_id,seat_id,usage_date,start_at,end_at,status,signed_at,sign_in_source,cancelled_at,cancel_reason,request_key_hash,request_payload_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,UNHEX(SHA2(?,256)),UNHEX(SHA2(?,256)))",
            seat==seat2?s2:s1,targetRoom,seat,date,Timestamp.from(begin),Timestamp.from(finish),state,source==null?null:Timestamp.from(begin),source,cancelled==null?null:Timestamp.from(cancelled),reason,key,key);
        return db.queryForObject("SELECT id FROM reservation WHERE request_key_hash=UNHEX(SHA2(?,256))",Long.class,key);
    }
    JsonNode stats(String kind,String params) throws Exception {
        MvcResult response=getAs("/admin/statistics/"+kind+"?"+params,admin);
        assertEquals(200,response.getResponse().getStatus(),body(response).toString()); return data(response);
    }
    void close(double expected,JsonNode actual){assertEquals(expected,actual.asDouble(),0.000000001);}
    @Test void countsRetainAllFactsAndHourlyIntervalsClipCancellationAndFuture() throws Exception {
        fixture(day,0,2,room,seat1,"COMPLETED","AUTO",null,null);
        long missed=fixture(day,10,12,room,seat1,"CANCELLED",null,at(10).plusSeconds(900),"NO_SHOW");
        fixture(day,11,13,room,seat1,"CANCELLED",null,at(9),"STUDENT");
        fixture(day,8,12,room,seat1,"CANCELLED","MANUAL",at(9).plusSeconds(1800),"RESOURCE_DISABLED");
        fixture(day,9,12,room,seat2,"CANCELLED","MANUAL",at(10),"QUALIFICATION_DISABLED");
        fixture(day,11,14,room,seat1,"RESERVED",null,null,null);
        fixture(day,10,12,room,seat2,"SIGNED","MANUAL",null,null);
        db.update("INSERT INTO violation_record(reservation_id,student_id,occurred_at) VALUES(?,?,?)",missed,s1,Timestamp.from(at(10).plusSeconds(900)));
        now=at(10).plusSeconds(1800);
        JsonNode total=stats("summary","studyRoomId="+room);
        assertEquals(7,total.path("reservationCount").asInt());assertEquals(4,total.path("signedCount").asInt());
        assertEquals(1,total.path("validViolationCount").asInt());assertEquals(4,total.path("cancelledCount").asInt());close(5.25,total.path("occupiedSeatHours"));
        String[] reasons={"STUDENT","NO_SHOW","RESOURCE_DISABLED","QUALIFICATION_DISABLED"};
        for(int i=0;i<4;i++){assertEquals(reasons[i],total.path("cancellationsByReason").get(i).path("cancelReason").asText());assertEquals(1,total.path("cancellationsByReason").get(i).path("count").asInt());}
        JsonNode hours=stats("hourly-occupancy","studyRoomId="+room).path("items");assertEquals(24,hours.size());
        double sum=0;for(int h=0;h<24;h++){assertEquals(h,hours.get(h).path("hour").asInt());sum+=hours.get(h).path("occupiedSeatHours").asDouble();}
        assertEquals(5.25,sum,0.000000001);close(1.5,hours.get(9).path("occupiedSeatHours"));close(0.75,hours.get(10).path("occupiedSeatHours"));close(0,hours.get(11).path("occupiedSeatHours"));
        db.update("UPDATE violation_record SET revoked_at=?,revoked_by_account_id=?,revocation_reason='测试撤销' WHERE reservation_id=?",Timestamp.from(now),adminId,missed);
        JsonNode after=stats("summary","studyRoomId="+room);assertEquals(0,after.path("validViolationCount").asInt());assertEquals(4,after.path("cancelledCount").asInt());assertEquals(4,after.path("signedCount").asInt());
    }
    @Test void midnightAnd24HourEndUseBeijingUsageDateAndHistoricalArchivedResources() throws Exception {
        fixture(day.minusDays(1),23,24,room,seat1,"COMPLETED","MANUAL",null,null);
        fixture(day,0,1,room,seat1,"COMPLETED","AUTO",null,null);
        fixture(day,2,3,otherRoom,otherSeat,"COMPLETED","MANUAL",null,null);
        now=at(4);
        db.update("UPDATE study_room SET resource_status='ARCHIVED',archived_at=? WHERE id=?",Timestamp.from(now),room);
        JsonNode today=stats("summary","studyRoomId="+room);assertEquals(1,today.path("reservationCount").asInt());close(1,today.path("occupiedSeatHours"));
        JsonNode hours=stats("hourly-occupancy","period=WEEK&studyRoomId="+room).path("items");close(1,hours.get(0).path("occupiedSeatHours"));close(1,hours.get(23).path("occupiedSeatHours"));
        assertEquals(2,stats("summary","period=WEEK&studyRoomId="+room).path("reservationCount").asInt());
        assertEquals(1,stats("summary","studyRoomId="+otherRoom).path("reservationCount").asInt());
    }
    @Test void weekMonthBoundariesIncludeFutureCountsButNotFutureOccupancy() throws Exception {
        LocalDate monday=day.minusDays(1);
        fixture(monday.minusDays(1),1,2,room,seat1,"COMPLETED","MANUAL",null,null);
        fixture(monday,1,2,room,seat1,"COMPLETED","MANUAL",null,null);
        fixture(monday.plusDays(6),1,2,room,seat1,"RESERVED",null,null,null);
        fixture(monday.plusDays(7),1,2,room,seat1,"RESERVED",null,null,null);
        JsonNode week=stats("summary","period=WEEK&studyRoomId="+room);assertEquals(monday.toString(),week.path("startDate").asText());assertEquals(monday.plusDays(6).toString(),week.path("endDate").asText());assertEquals(2,week.path("reservationCount").asInt());close(1,week.path("occupiedSeatHours"));
        fixture(day.withDayOfMonth(1).minusDays(1),1,2,room,seat1,"COMPLETED","MANUAL",null,null);
        fixture(day.withDayOfMonth(1).plusMonths(1),1,2,room,seat1,"RESERVED",null,null,null);
        JsonNode month=stats("summary","period=MONTH&studyRoomId="+room);assertEquals("2031-05-01",month.path("startDate").asText());assertEquals("2031-05-31",month.path("endDate").asText());assertEquals(4,month.path("reservationCount").asInt());
        now=Instant.parse("2032-02-28T16:00:00Z");JsonNode leap=stats("summary","period=MONTH&studyRoomId="+room);assertEquals("2032-02-29",leap.path("endDate").asText());
        now=Instant.parse("2030-12-31T16:00:00Z");JsonNode year=stats("summary","period=WEEK&studyRoomId="+room);assertEquals("2030-12-30",year.path("startDate").asText());assertEquals("2031-01-05",year.path("endDate").asText());
    }
    @Test void emptyScopeIsZeroFilledAndAdminBoundaryAndValidationAreEnforced() throws Exception {
        for(String kind:new String[]{"summary","hourly-occupancy"}) {
            String path="/admin/statistics/"+kind;
            assertEquals(401,getAs(path,null).getResponse().getStatus());assertEquals(403,getAs(path,t1).getResponse().getStatus());
            for(String query:new String[]{"period=YEAR","period=","period=today","studyRoomId=0","studyRoomId=1.0","studyRoomId=9223372036854775808"})assertEquals(400,getAs(path+"?"+query,admin).getResponse().getStatus(),query);
            assertEquals(404,getAs(path+"?studyRoomId=9223372036854775807",admin).getResponse().getStatus());
        }
        JsonNode empty=stats("summary","studyRoomId="+room);assertEquals(0,empty.path("reservationCount").asInt());assertEquals(4,empty.path("cancellationsByReason").size());close(0,empty.path("occupiedSeatHours"));
        JsonNode hours=stats("hourly-occupancy","studyRoomId="+room).path("items");assertEquals(24,hours.size());for(JsonNode item:hours)close(0,item.path("occupiedSeatHours"));
        long count=db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=?",Long.class,room);
        fixture(day,1,2,room,seat1,"RESERVED",null,null,null);now=at(4);
        stats("summary","studyRoomId="+room);stats("hourly-occupancy","studyRoomId="+room);
        assertEquals(count+1,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND status='RESERVED'",Long.class,room));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id IN (?,?)",Integer.class,s1,s2));
    }
}
