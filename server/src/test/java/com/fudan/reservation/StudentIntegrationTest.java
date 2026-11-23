package com.fudan.reservation;

import com.fasterxml.jackson.databind.*;
import com.fudan.reservation.security.PasswordHasher;
import com.fudan.reservation.mapper.account.StudentMapper;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockPart;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc(print=MockMvcPrint.NONE)
@EnabledIfEnvironmentVariable(named="RUN_STUDENT_INTEGRATION",matches="true")
class StudentIntegrationTest {
    static final String PREFIX="fudan:reservation:student-tests:"+UUID.randomUUID()+":";
    static final String PASSWORD="Stage3init123";
    @DynamicPropertySource static void settings(DynamicPropertyRegistry registry) {registry.add("reservation.redis-key-prefix",()->PREFIX);}
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired PasswordHasher passwords;
    @Autowired StringRedisTemplate redis;
    @SpyBean StudentMapper studentMapper;
    @SpyBean OperationLogMapper audit;
    String marker,admin,departmentName;
    long adminId,department;
    final List<String> tokens=new ArrayList<>();
    @BeforeEach void setup() throws Exception {
        marker="it-stu-"+UUID.randomUUID().toString().replace("-","").substring(0,12);
        department=db.queryForObject("SELECT MIN(id) FROM department",Long.class);
        departmentName=db.queryForObject("SELECT name FROM department WHERE id=?",String.class,department);
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('ADMIN',?,'student-test-admin@example.edu',?,0)",marker+"admin",passwords.hash(PASSWORD));
        adminId=db.queryForObject("SELECT id FROM login_account WHERE login_name=? AND account_type='ADMIN'",Long.class,marker+"admin");
        db.update("INSERT INTO management_account_role(account_id,role_id) SELECT ?,id FROM management_role WHERE code='SYSTEM_ADMIN'",adminId);
        admin=login("ADMIN",marker+"admin",PASSWORD);
    }
    @AfterEach void cleanup() throws Exception {
        for(String token:tokens)mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+token));
        List<Long> ids=db.queryForList("SELECT id FROM login_account WHERE login_name LIKE ?",Long.class,marker+"%");
        if(!ids.isEmpty()) {
            String marks=String.join(",",Collections.nCopies(ids.size(),"?"));Object[] values=ids.toArray();
            db.update("DELETE FROM operation_log WHERE object_type='ACCOUNT' AND object_id IN ("+marks+")",values);
            db.update("DELETE FROM mock_email WHERE recipient_account_id IN ("+marks+")",values);
            db.update("DELETE FROM student_profile WHERE account_id IN ("+marks+")",values);
            db.update("DELETE FROM management_account_role WHERE account_id IN ("+marks+")",values);
            db.update("DELETE FROM login_account WHERE id IN ("+marks+")",values);
        }
        Set<String> keys=redis.keys(PREFIX+"*");if(keys!=null && !keys.isEmpty())redis.delete(keys);
    }
    String input(Object... values) throws Exception {Map<String,Object> data=new LinkedHashMap<>();for(int i=0;i<values.length;i+=2)data.put(values[i].toString(),values[i+1]);return json.writeValueAsString(data);}
    JsonNode body(MvcResult result) throws Exception {return json.readTree(result.getResponse().getContentAsByteArray());}
    MvcResult request(MockHttpServletRequestBuilder builder,String token) throws Exception {if(token!=null)builder.header("Authorization","Bearer "+token);return mvc.perform(builder).andReturn();}
    MvcResult postTo(String path,String data,String token) throws Exception {return request(post("/api/v1"+path).contentType(MediaType.APPLICATION_JSON).content(data),token);}
    MvcResult getAs(String path,String token) throws Exception {return request(get("/api/v1"+path),token);}
    String login(String type,String name,String password) throws Exception {
        MvcResult result=postTo("/auth/sessions",input("accountType",type,"loginName",name,"password",password),null);
        assertEquals(200,result.getResponse().getStatus(),"login");String token=body(result).path("data").path("token").asText();tokens.add(token);return token;
    }
    MvcResult create(String suffix) throws Exception {return postTo("/admin/students",input("loginName",marker+suffix,"name",marker+suffix,"departmentId",Long.toString(department),"email","student@example.edu","initialPassword",PASSWORD),admin);}
    String header() {return "学号,姓名,所属院系,邮箱\r\n";}
    String row(String suffix,String name,String email) {return marker+suffix+","+name+","+departmentName+","+email+"\r\n";}
    MvcResult importCsv(byte[] bytes,String token,String... extra) throws Exception {
        MockPart file=new MockPart("file","students.csv",bytes);file.getHeaders().setContentType(MediaType.parseMediaType("text/csv;charset=UTF-8"));
        MockPart password=new MockPart("initialPassword",PASSWORD.getBytes(StandardCharsets.UTF_8));password.getHeaders().setContentType(MediaType.parseMediaType("text/plain;charset=UTF-8"));
        MockMultipartHttpServletRequestBuilder builder=multipart("/api/v1/admin/student-imports").part(file,password);
        if(extra.length>0)builder.part(new MockPart("role","ADMIN".getBytes(StandardCharsets.UTF_8)));
        return request(builder,token);
    }
    MvcResult importCsv(String text) throws Exception {return importCsv(text.getBytes(StandardCharsets.UTF_8),admin);}
    int countStudents() {return db.queryForObject("SELECT COUNT(*) FROM login_account WHERE account_type='STUDENT' AND login_name LIKE ?",Integer.class,marker+"%");}

    @Test void singleRegistrationCreatesReadonlyProfileAndUsableInitialLogin() throws Exception {
        MvcResult created=create("one");assertEquals(201,created.getResponse().getStatus());JsonNode student=body(created).path("data");
        assertTrue(student.path("mustChangePassword").asBoolean());assertFalse(student.has("passwordHash"));assertFalse(student.has("credentialVersion"));
        assertTrue(student.path("id").isTextual());assertEquals(200,getAs("/admin/students/"+student.path("id").asText(),admin).getResponse().getStatus());
        String token=login("STUDENT",marker+"one",PASSWORD);assertTrue(body(getAs("/auth/me",token)).path("data").path("mustChangePassword").asBoolean());
        assertEquals(403,getAs("/admin/students",token).getResponse().getStatus());assertEquals(401,getAs("/admin/students",null).getResponse().getStatus());
        assertEquals(409,create("one").getResponse().getStatus());
    }
    @Test void namesAreCaseSensitiveAndListSearchEscapesWildcards() throws Exception {
        assertEquals(201,create("Case").getResponse().getStatus());assertEquals(201,create("case").getResponse().getStatus());assertEquals(201,create("%_!").getResponse().getStatus());
        MvcResult exact=request(get("/api/v1/admin/students").param("keyword",marker+"%_!"),admin);assertEquals(1,body(exact).path("data").path("total").asInt());
        assertEquals(400,getAs("/admin/students?pageSize=101",admin).getResponse().getStatus());assertEquals(0,body(getAs("/admin/students?pageNo=99999",admin)).path("data").path("items").size());
    }
    @Test void csvImportsBomAndQuotedFieldsWithIndependentSalts() throws Exception {
        MvcResult result=importCsv("\uFEFF"+header()+row("A","\"姓,名\"","a@example.edu")+row("a","\"多\r\n行\"","b@example.edu"));
        assertEquals(201,result.getResponse().getStatus());assertEquals(2,body(result).path("data").path("importedCount").asInt());
        assertEquals(2,db.queryForObject("SELECT COUNT(DISTINCT password_hash) FROM login_account WHERE account_type='STUDENT' AND login_name LIKE ?",Integer.class,marker+"%"));
        login("STUDENT",marker+"A",PASSWORD);login("STUDENT",marker+"a",PASSWORD);
    }
    @Test void csvErrorsAreReportedByPhysicalLineAndEntireBatchIsRejected() throws Exception {
        MvcResult result=importCsv(header()+row("valid","有效","v@example.edu")+row("bad","","not-email"));
        assertEquals(400,result.getResponse().getStatus());assertEquals(11006,body(result).path("code").asInt());assertEquals(0,countStudents());
        for(JsonNode error:body(result).path("data").path("fieldErrors"))assertEquals(3,error.path("rowNo").asInt());
        assertEquals(400,postTo("/admin/students",input("loginName",marker+"new","name","姓名","departmentId",Long.toString(department),"email","not-email","initialPassword",PASSWORD),admin).getResponse().getStatus());
    }
    @Test void duplicatesExistingAndWithinFileReturnConflictWithoutOverwrite() throws Exception {
        create("existing");String original=db.queryForObject("SELECT password_hash FROM login_account WHERE login_name=?",String.class,marker+"existing");
        MvcResult existing=importCsv(header()+row("fresh","新增","a@example.edu")+row("existing","覆盖尝试","b@example.edu"));
        assertEquals(11005,body(existing).path("code").asInt());assertEquals(1,countStudents());assertEquals(original,db.queryForObject("SELECT password_hash FROM login_account WHERE login_name=?",String.class,marker+"existing"));
        assertEquals(409,importCsv(header()+row("dup","一","a@example.edu")+row("dup","二","b@example.edu")).getResponse().getStatus());assertEquals(1,countStudents());
    }
    @Test void csvLimitsAndUnknownMultipartFieldsAreRejectedBeforeWriting() throws Exception {
        StringBuilder rows=new StringBuilder(header());for(int i=0;i<1001;i++)rows.append(row("n"+i,"姓名","a@example.edu"));
        assertEquals(413,importCsv(rows.toString()).getResponse().getStatus());assertEquals(413,importCsv(new byte[1048577],admin).getResponse().getStatus());
        assertEquals(400,importCsv((header()+row("one","姓名","a@example.edu")).getBytes(StandardCharsets.UTF_8),admin,"role").getResponse().getStatus());assertEquals(0,countStudents());
    }
    @Test void profileInsertFailureRollsBackAllCreatedAccounts() throws Exception {
        doThrow(new org.springframework.dao.DataIntegrityViolationException("fixture failure")).when(studentMapper).insertBatch(anyList());
        assertEquals(500,importCsv(header()+row("one","一","a@example.edu")+row("two","二","b@example.edu")).getResponse().getStatus());assertEquals(0,countStudents());
    }
    @Test void concurrentImportsCannotPartiallyRegisterLosingBatch() throws Exception {
        ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch start=new CountDownLatch(1);
        try {
            Future<Integer> a=pool.submit(()->{start.await();return importCsv(header()+row("shared","共用","s@example.edu")+row("onlyA","甲","a@example.edu")).getResponse().getStatus();});
            Future<Integer> b=pool.submit(()->{start.await();return importCsv(header()+row("shared","共用","s@example.edu")+row("onlyB","乙","b@example.edu")).getResponse().getStatus();});start.countDown();
            List<Integer> statuses=Arrays.asList(a.get(60,TimeUnit.SECONDS),b.get(60,TimeUnit.SECONDS));Collections.sort(statuses);assertEquals(Arrays.asList(201,409),statuses);assertEquals(2,countStudents());
        } finally {pool.shutdownNow();}
    }
    @Test void manualResetRequiresVerificationInvalidatesOldLoginAndAuditsWithoutSecrets() throws Exception {
        JsonNode created=body(create("reset")).path("data");String id=created.path("id").asText();String token=login("STUDENT",marker+"reset",PASSWORD);
        String path="/admin/students/"+id+"/password-resets";
        assertEquals(400,postTo(path,input("identityVerified",false,"reason","核验","temporaryPassword","Temporary123"),admin).getResponse().getStatus());
        MvcResult reset=postTo(path,input("identityVerified",true,"reason","已核验校园卡","temporaryPassword","Temporary123"),admin);assertEquals(200,reset.getResponse().getStatus());
        assertTrue(body(reset).path("data").path("student").path("mustChangePassword").asBoolean());assertFalse(reset.getResponse().getContentAsString().contains("Temporary123"));
        assertEquals(401,getAs("/auth/me",token).getResponse().getStatus());login("STUDENT",marker+"reset","Temporary123");
        String details=db.queryForObject("SELECT CAST(details AS CHAR) FROM operation_log WHERE action_type='ADMIN_RESET_PASSWORD' AND object_id=?",String.class,created.path("accountId").asLong());
        assertTrue(json.readTree(details).path("identityVerified").asBoolean());assertFalse(details.contains("Temporary123"));
        assertEquals(adminId,db.queryForObject("SELECT operator_account_id FROM operation_log WHERE action_type='ADMIN_RESET_PASSWORD' AND object_id=?",Long.class,created.path("accountId").asLong()).longValue());
    }
    @Test void manualResetAuditFailureLeavesPasswordAndVersionUnchanged() throws Exception {
        JsonNode created=body(create("rollback")).path("data");String id=created.path("id").asText();String token=login("STUDENT",marker+"rollback",PASSWORD);
        doThrow(new org.springframework.dao.DataIntegrityViolationException("fixture failure")).when(audit).insertManualReset(anyLong(),eq(created.path("accountId").asLong()),anyString(),anyString(),any(byte[].class),any(java.time.Instant.class));
        assertEquals(500,postTo("/admin/students/"+id+"/password-resets",input("identityVerified",true,"reason","核验","temporaryPassword","Temporary123"),admin).getResponse().getStatus());
        assertEquals(200,getAs("/auth/me",token).getResponse().getStatus());login("STUDENT",marker+"rollback",PASSWORD);
        assertEquals(0,db.queryForObject("SELECT credential_version FROM login_account WHERE id=?",Long.class,created.path("accountId").asLong()).longValue());
    }
    @Test @EnabledIfEnvironmentVariable(named="RUN_IMPORT_LOAD_TEST",matches="true")
    void oneThousandRecordsUseRealIndependentPasswordHashes() throws Exception {
        StringBuilder csv=new StringBuilder(header());for(int i=0;i<1000;i++)csv.append(row("load"+i,"批量学生"+i,"load@example.edu"));
        long start=System.nanoTime();MvcResult result=importCsv(csv.toString());long elapsed=TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
        System.out.println("IMPORT_LOAD_TEST records=1000 elapsedMs="+elapsed);
        assertEquals(201,result.getResponse().getStatus());assertEquals(1000,body(result).path("data").path("importedCount").asInt());assertEquals(1000,countStudents());
        assertEquals(1000,db.queryForObject("SELECT COUNT(DISTINCT password_hash) FROM login_account WHERE account_type='STUDENT' AND login_name LIKE ?",Integer.class,marker+"%"));
        assertTrue(elapsed<900000,"导入应在已确认的900秒技术超时内完成");login("STUDENT",marker+"load999",PASSWORD);
    }
}
