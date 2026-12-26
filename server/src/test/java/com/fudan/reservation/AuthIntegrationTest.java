package com.fudan.reservation;

import com.fasterxml.jackson.databind.*;
import com.fudan.reservation.security.PasswordHasher;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

/** 显式启用后使用独立测试账号；不修改初始化管理员和学生。 */
@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named="RUN_AUTH_INTEGRATION", matches="true")
class AuthIntegrationTest {
    static final String PREFIX="fudan:reservation:auth-tests:"+UUID.randomUUID()+":";
    @DynamicPropertySource static void settings(DynamicPropertyRegistry registry) {
        registry.add("reservation.redis-key-prefix",()->PREFIX);
    }
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired StringRedisTemplate redis;
    @Autowired PasswordHasher passwords;
    @SpyBean com.fudan.reservation.security.RedisSecurityStore security;
    @SpyBean com.fudan.reservation.mapper.audit.OperationLogMapper auditMapper;
    @SpyBean com.fudan.reservation.mapper.notification.MockEmailMapper mailMapper;
    long studentId, adminId, departmentId;
    String studentName, adminName;
    final List<String> tokens=new ArrayList<>();
    @BeforeEach void fixtures() {
        String suffix=UUID.randomUUID().toString().replace("-", "").substring(0,16);
        studentName="it-s-"+suffix; adminName="it-a-"+suffix;
        departmentId=db.queryForObject("SELECT MIN(id) FROM department",Long.class);
        String hash=passwords.hash("fudan123");
        for (String[] row:new String[][]{{"STUDENT",studentName},{"ADMIN",adminName}}) {
            db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES (?,?,?, ?,?)",
                    row[0],row[1],"integration@example.edu",hash,"STUDENT".equals(row[0])?1:0);
        }
        studentId=db.queryForObject("SELECT id FROM login_account WHERE account_type='STUDENT' AND login_name=?",Long.class,studentName);
        adminId=db.queryForObject("SELECT id FROM login_account WHERE account_type='ADMIN' AND login_name=?",Long.class,adminName);
        db.update("INSERT INTO management_account_role(account_id,role_id) SELECT ?,id FROM management_role WHERE code='SYSTEM_ADMIN'",adminId);
        db.update("INSERT INTO student_profile(account_id,name,department_id) VALUES (?,'集成测试',?)",studentId,departmentId);
    }
    @AfterEach void cleanup() throws Exception {
        for (String token:tokens) mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+token));
        db.update("DELETE FROM mock_email WHERE recipient_account_id IN (?,?)",studentId,adminId);
        db.update("DELETE FROM operation_log WHERE operator_account_id IN (?,?)",studentId,adminId);
        db.update("DELETE FROM student_profile WHERE account_id=?",studentId);
        db.update("DELETE FROM management_account_role WHERE account_id=?",adminId);
        db.update("DELETE FROM login_account WHERE id IN (?,?)",studentId,adminId);
        Set<String> keys=redis.keys(PREFIX+"*");
        if (keys!=null && !keys.isEmpty()) redis.delete(keys);
    }
    JsonNode body(MvcResult result) throws Exception { return json.readTree(result.getResponse().getContentAsByteArray()); }
    String input(Object... values) throws Exception {
        Map<String,Object> map=new LinkedHashMap<>(); for(int i=0;i<values.length;i+=2) map.put(values[i].toString(),values[i+1]);
        return json.writeValueAsString(map);
    }
    MvcResult postJson(String path,String token,String data) throws Exception {
        org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request=post("/api/v1"+path).contentType(MediaType.APPLICATION_JSON).content(data);
        if (token!=null) request.header("Authorization","Bearer "+token);
        return mvc.perform(request).andReturn();
    }
    String login(String type,String name,String password) throws Exception {
        MvcResult result=postJson("/auth/sessions",null,input("accountType",type,"loginName",name,"password",password));
        assertEquals(200,result.getResponse().getStatus(),"Login should succeed");
        String token=body(result).path("data").path("token").asText(); assertFalse(token.isEmpty()); tokens.add(token); return token;
    }
    MvcResult getAs(String path,String token) throws Exception { return mvc.perform(get("/api/v1"+path).header("Authorization","Bearer "+token)).andReturn(); }

    @Test void windowsAreIndependentRoleProtectedAndLogoutIsIdempotent() throws Exception {
        String one=login("STUDENT",studentName,"fudan123"), two=login("STUDENT",studentName,"fudan123");
        assertNotEquals(one,two);
        MvcResult me=getAs("/auth/me",one);
        assertEquals(200,me.getResponse().getStatus());
        assertEquals("no-store",me.getResponse().getHeader("Cache-Control"));
        assertEquals("STUDENT",body(me).path("data").path("accountType").asText());
        assertFalse(body(me).path("data").has("passwordHash")); assertFalse(body(me).path("data").has("credentialVersion"));
        assertEquals(403,getAs("/admin/mock-emails",one).getResponse().getStatus());
        mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+one));
        assertEquals(401,getAs("/auth/me",one).getResponse().getStatus());
        assertEquals(200,getAs("/auth/me",two).getResponse().getStatus());
        assertEquals(200,mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+one)).andReturn().getResponse().getStatus());
    }
    @Test void fiveFailuresTriggerCooldownAndInputsAreStrict() throws Exception {
        assertEquals(400,postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password",123)).getResponse().getStatus());
        assertEquals(400,postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password","fudan123","role","ADMIN")).getResponse().getStatus());
        assertEquals(400,postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password",String.join("",Collections.nCopies(65,"😀")))).getResponse().getStatus());
        for(int i=0;i<4;i++) assertEquals(11001,body(postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password","wrong"))).path("code").asInt());
        MvcResult fifth=postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password","wrong"));
        assertEquals(429,fifth.getResponse().getStatus()); assertTrue(body(fifth).path("data").path("retryAfterSeconds").asInt()>0);
        assertEquals(429,postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password","fudan123")).getResponse().getStatus());
    }
    @Test void passwordChangeKeepsOnlyCurrentWindowWithoutRenewal() throws Exception {
        String one=login("STUDENT",studentName,"fudan123"), two=login("STUDENT",studentName,"fudan123");
        String key=PREFIX+"security:session:"+com.fudan.reservation.util.Digests.hex(one);
        long ttl=redis.getExpire(key,TimeUnit.MILLISECONDS);
        assertTrue(ttl>28700000 && ttl<=28800000);
        MvcResult wrong=postJson("/auth/password-changes",one,input("currentPassword","wrong","newPassword","Changed123","confirmPassword","Changed123"));
        assertEquals(400,wrong.getResponse().getStatus()); assertEquals(200,getAs("/auth/me",one).getResponse().getStatus());
        MvcResult changed=postJson("/auth/password-changes",one,input("currentPassword","fudan123","newPassword","Changed123","confirmPassword","Changed123"));
        assertEquals(200,changed.getResponse().getStatus()); assertFalse(body(changed).path("data").path("loginRequired").asBoolean());
        assertEquals(200,getAs("/auth/me",one).getResponse().getStatus()); assertEquals(401,getAs("/auth/me",two).getResponse().getStatus());
        assertTrue(redis.getExpire(key,TimeUnit.MILLISECONDS)<=ttl);
        assertFalse(body(getAs("/auth/me",one)).path("data").path("mustChangePassword").asBoolean());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=?",Integer.class,studentId));
        login("STUDENT",studentName,"Changed123");
    }
    String sendCode(String type,String name,long id) throws Exception {
        MvcResult sent=postJson("/auth/password-recovery-codes",null,input("accountType",type,"loginName",name));
        assertEquals(200,sent.getResponse().getStatus()); assertTrue(body(sent).path("data").isNull());
        String mail=db.queryForObject("SELECT body FROM mock_email WHERE recipient_account_id=? ORDER BY id DESC LIMIT 1",String.class,id);
        Matcher matcher=Pattern.compile("[0-9]{6}").matcher(mail); assertTrue(matcher.find()); return matcher.group();
    }
    @Test void recoveryUsesAdminMailConsumesOnceAndRevokesAllSessions() throws Exception {
        String student=login("STUDENT",studentName,"fudan123"), admin=login("ADMIN",adminName,"fudan123");
        String code=sendCode("STUDENT",studentName,studentId);
        assertEquals(429,postJson("/auth/password-recovery-codes",null,input("accountType","STUDENT","loginName",studentName)).getResponse().getStatus());
        MvcResult mail=getAs("/admin/mock-emails",admin);
        assertEquals(200,mail.getResponse().getStatus());
        String mailId=body(mail).path("data").path("items").get(0).path("id").asText();
        assertTrue(body(getAs("/admin/mock-emails/"+mailId,admin)).path("data").path("body").asText().contains(code));
        String data=input("accountType","STUDENT","loginName",studentName,"code",code,"newPassword","Recovered123","confirmPassword","Recovered123");
        MvcResult reset=postJson("/auth/password-resets",null,data);
        assertEquals(200,reset.getResponse().getStatus()); assertTrue(body(reset).path("data").path("loginRequired").asBoolean());
        assertEquals(401,getAs("/auth/me",student).getResponse().getStatus());
        assertEquals(400,postJson("/auth/password-resets",null,data).getResponse().getStatus());
        String fresh=login("STUDENT",studentName,"Recovered123");
        assertFalse(body(getAs("/auth/me",fresh)).path("data").path("mustChangePassword").asBoolean());
        JsonNode logs=body(getAs("/admin/operation-logs",admin)).path("data").path("items");
        assertEquals("EMAIL_SELF_SERVICE",logs.get(0).path("operationSource").asText());
        assertFalse(logs.toString().contains(code));
    }
    @Test void wrongRecoveryCodeFiveTimesInvalidatesOnlyThatCode() throws Exception {
        String code=sendCode("STUDENT",studentName,studentId);
        String wrong="000000".equals(code)?"111111":"000000";
        for (int i=0;i<5;i++) assertEquals(400,postJson("/auth/password-resets",null,input("accountType","STUDENT","loginName",studentName,"code",wrong,"newPassword","Recovered123","confirmPassword","Recovered123")).getResponse().getStatus());
        assertEquals(400,postJson("/auth/password-resets",null,input("accountType","STUDENT","loginName",studentName,"code",code,"newPassword","Recovered123","confirmPassword","Recovered123")).getResponse().getStatus());
        login("STUDENT",studentName,"fudan123");
    }
    @Test void disabledQualificationRejectsOldSessionsAndCorrectPassword() throws Exception {
        String token=login("STUDENT",studentName,"fudan123");
        db.update("UPDATE student_profile SET qualification_status='DISABLED',disabled_at=UTC_TIMESTAMP(3) WHERE account_id=?",studentId);
        db.update("UPDATE login_account SET credential_version=credential_version+1 WHERE id=?",studentId);
        assertEquals(11002,body(getAs("/auth/me",token)).path("code").asInt());
        assertEquals(11002,body(postJson("/auth/sessions",null,input("accountType","STUDENT","loginName",studentName,"password","fudan123"))).path("code").asInt());
    }
    @Test void committedPasswordIsNotReportedAsFailedWhenSessionContinuationFails() throws Exception {
        String token=login("STUDENT",studentName,"fudan123");
        doThrow(new org.springframework.data.redis.RedisConnectionFailureException("simulated"))
                .when(security).advance(eq(token),eq(studentId),eq(0L),eq(1L));
        MvcResult changed=postJson("/auth/password-changes",token,input("currentPassword","fudan123","newPassword","Changed123","confirmPassword","Changed123"));
        assertEquals(200,changed.getResponse().getStatus()); assertTrue(body(changed).path("data").path("passwordChanged").asBoolean());
        assertTrue(body(changed).path("data").path("loginRequired").asBoolean());
        assertEquals(401,getAs("/auth/me",token).getResponse().getStatus());
        login("STUDENT",studentName,"Changed123");
    }
    @Test void explicitRollbackDoesNotRestoreConsumedRecoveryCode() throws Exception {
        String code=sendCode("STUDENT",studentName,studentId);
        doThrow(new org.springframework.dao.DataIntegrityViolationException("simulated"))
                .when(auditMapper).insertEmailReset(eq(studentId),anyString(),any(byte[].class),any(java.time.Instant.class));
        String data=input("accountType","STUDENT","loginName",studentName,"code",code,"newPassword","Recovered123","confirmPassword","Recovered123");
        MvcResult reset=postJson("/auth/password-resets",null,data);
        assertEquals(500,reset.getResponse().getStatus()); assertTrue(body(reset).path("data").path("codeConsumed").asBoolean());
        assertEquals(400,postJson("/auth/password-resets",null,data).getResponse().getStatus());
        login("STUDENT",studentName,"fudan123");
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=?",Integer.class,studentId));
    }
    @Test void failedResendKeepsPreviouslyActiveCodeAndDoesNotRestartInterval() throws Exception {
        String original=sendCode("STUDENT",studentName,studentId);
        // 仅推进本测试账号的重发条件，不等待真实60秒；生产逻辑不提供调时或解锁接口。
        String interval=PREFIX+"security:recovery:"+studentId+":interval";
        redis.delete(interval);
        doThrow(new org.springframework.dao.DataIntegrityViolationException("simulated"))
                .when(mailMapper).insertRecovery(eq(studentId),anyString(),anyString(),any(byte[].class),any(java.time.Instant.class));
        MvcResult failed=postJson("/auth/password-recovery-codes",null,input("accountType","STUDENT","loginName",studentName));
        assertEquals(500,failed.getResponse().getStatus()); assertFalse(Boolean.TRUE.equals(redis.hasKey(interval)));
        MvcResult reset=postJson("/auth/password-resets",null,input("accountType","STUDENT","loginName",studentName,"code",original,"newPassword","Recovered123","confirmPassword","Recovered123"));
        assertEquals(200,reset.getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=?",Integer.class,studentId));
    }
    @Test void interruptedActivationIsResolvedFromStableMailWithoutDuplicateSend() throws Exception {
        doThrow(new org.springframework.data.redis.RedisConnectionFailureException("simulated"))
                .doCallRealMethod().when(security).recovery(eq(studentId),eq("ACTIVATE"),anyString(),eq(""));
        MvcResult interrupted=postJson("/auth/password-recovery-codes",null,input("accountType","STUDENT","loginName",studentName));
        assertEquals(503,interrupted.getResponse().getStatus()); assertTrue(body(interrupted).path("data").path("resultUncertain").asBoolean());
        String mail=db.queryForObject("SELECT body FROM mock_email WHERE recipient_account_id=?",String.class,studentId);
        Matcher matcher=Pattern.compile("[0-9]{6}").matcher(mail); assertTrue(matcher.find());
        MvcResult reset=postJson("/auth/password-resets",null,input("accountType","STUDENT","loginName",studentName,"code",matcher.group(),"newPassword","Recovered123","confirmPassword","Recovered123"));
        assertEquals(200,reset.getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=?",Integer.class,studentId));
    }
    @Test void concurrentResetConsumesCodeOnlyOnce() throws Exception {
        String code=sendCode("STUDENT",studentName,studentId);
        String data=input("accountType","STUDENT","loginName",studentName,"code",code,"newPassword","Recovered123","confirmPassword","Recovered123");
        java.util.concurrent.ExecutorService pool=java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            java.util.concurrent.CountDownLatch start=new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.Callable<Integer> request=()->{ start.await(); return postJson("/auth/password-resets",null,data).getResponse().getStatus(); };
            java.util.concurrent.Future<Integer> first=pool.submit(request), second=pool.submit(request); start.countDown();
            List<Integer> statuses=Arrays.asList(first.get(30,TimeUnit.SECONDS),second.get(30,TimeUnit.SECONDS));
            Collections.sort(statuses); assertEquals(Arrays.asList(200,400),statuses);
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=?",Integer.class,studentId));
        } finally { pool.shutdownNow(); }
    }
}
