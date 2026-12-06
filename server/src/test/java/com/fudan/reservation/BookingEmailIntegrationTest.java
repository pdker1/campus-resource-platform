package com.fudan.reservation;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.mapper.notification.BookingEmailDeliveryMapper;
import com.fudan.reservation.service.notification.impl.BookingEmailDeliveryService;
import com.fudan.reservation.service.notification.impl.SmtpBookingEmailTransport;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.core.env.Environment;
import org.springframework.boot.test.mock.mockito.SpyBean;
import com.fudan.reservation.security.ManagementAccess;
import javax.mail.Session;
import javax.mail.internet.MimeMessage;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real isolated MySQL/Redis + loopback SMTP receiver. No external address or debug endpoint. */
@SpringBootTest(properties={"fixture.target=email","booking-email.enabled=true","booking-email.dispatch-enabled=false",
        "booking-email.host=127.0.0.1","booking-email.port=12525","booking-email.start-tls-required=false",
        "booking-email.max-attempts=2","booking-email.retry-delay-seconds=1"})
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class BookingEmailIntegrationTest extends ReservationIntegrationTest {
    @Autowired BookingEmailDeliveryService deliveries;
    @Autowired BookingEmailDeliveryMapper deliveryRows;
    @Autowired BookingEmailProperties emailProperties;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired Environment environment;
    @SpyBean ManagementAccess managementAccess;
    @SpyBean SmtpBookingEmailTransport smtpTransport;
    Path mailbox() { return Paths.get(System.getProperty("integration.mailbox.directory")); }
    @BeforeAll void isolatedTargetOnly() {
        assertEquals("jdbc:mysql://127.0.0.1:13306/fudan_reservation_email_it?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8",environment.getProperty("spring.datasource.url"));
        assertEquals("127.0.0.1",environment.getProperty("spring.redis.host"));
        assertEquals("16379",environment.getProperty("spring.redis.port"));
        assertTrue(environment.getProperty("spring.redis.url","").isEmpty());
        assertEquals(mailbox().getParent().resolve("mysql-data").toAbsolutePath().normalize(),Paths.get(db.queryForObject("SELECT @@datadir",String.class)).toAbsolutePath().normalize());
    }
    void fault(String key,Object value) throws Exception {
        Map<String,Object> mode=new LinkedHashMap<>();mode.put("recipientPrefix",marker);mode.put(key,value);
        Files.write(mailbox().resolve("test-mode.json"),json.writeValueAsBytes(mode));
    }
    @BeforeEach void emailSetup() throws Exception {
        emailProperties.setEnabled(true); emailProperties.setPort(12525);
        db.update("UPDATE login_account SET email=? WHERE id=?",marker+"@example.invalid",a1);
        Files.write(mailbox().resolve("test-mode.json"),"{}".getBytes(StandardCharsets.UTF_8));
    }
    @AfterEach void emailCleanup() throws Exception {
        Files.write(mailbox().resolve("test-mode.json"),"{}".getBytes(StandardCharsets.UTF_8));
        emailProperties.setEnabled(true); emailProperties.setPort(12525);
        db.update("DELETE d FROM booking_email_delivery d JOIN mock_email m ON m.id=d.mock_email_id WHERE m.recipient_account_id IN (?,?,?)",adminId,a1,a2);
        db.update("DELETE FROM operation_log WHERE operator_account_id=?",adminId);
    }
    long mailId(String reservation,String template) {
        return db.queryForObject("SELECT id FROM mock_email WHERE reservation_id=? AND template_code=?",Long.class,reservation,template);
    }
    String state(long mail) { return db.queryForObject("SELECT status FROM booking_email_delivery WHERE mock_email_id=?",String.class,mail); }
    List<com.fasterxml.jackson.databind.JsonNode> receipts(long mail) throws Exception {
        List<com.fasterxml.jackson.databind.JsonNode> result=new ArrayList<>();
        if(!Files.exists(mailbox().resolve("index.json"))) return result;
        for(com.fasterxml.jackson.databind.JsonNode item:json.readTree(Files.readAllBytes(mailbox().resolve("index.json"))))
            if(item.path("messageId").asText().equals("<booking-email-"+mail+"@reservation.local>")
                    && item.path("recipients").toString().contains(marker+"@example.invalid")) result.add(item);
        return result;
    }
    void received(long mail,String text) throws Exception {
        List<com.fasterxml.jackson.databind.JsonNode> items=receipts(mail); assertEquals(1,items.size());
        byte[] bytes=Files.readAllBytes(mailbox().resolve(items.get(0).path("filename").asText()));
        MimeMessage message=new MimeMessage(Session.getInstance(new Properties()),new ByteArrayInputStream(bytes));
        assertTrue(message.getContent().toString().contains(text));
    }
    @Test void threeDueNodesActuallyReachSmtpReceiverAndBusinessStateRemainsIndependent() throws Exception {
        String id=create(seat1,10,11,t1);
        String[] templates={"BEFORE_REMINDER","UNSIGNED_REMINDER","NO_SHOW_CANCELLED"};
        java.time.Instant[] times={at(10).minusSeconds(900),at(10).plusSeconds(600),at(10).plusSeconds(900)};
        for(int i=0;i<templates.length;i++) {
            now=times[i]; catchup(); long mail=mailId(id,templates[i]);
            assertEquals("PENDING",state(mail)); assertEquals(0,receipts(mail).size());
            assertEquals(1,deliveries.dispatchBatch()); assertEquals("ACCEPTED",state(mail));
            received(mail,i==2?"记录一次违约":"请按规定完成签到");
            assertEquals(0,deliveries.dispatchBatch());
        }
        assertEquals("CANCELLED",db.queryForObject("SELECT status FROM reservation WHERE id=?",String.class,id));
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE reservation_id=?",Integer.class,id));
    }
    @Test void expiredAndSignedRemindersAreSuppressedWhileCancellationStillDelivers() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).minusSeconds(900);catchup();long before=mailId(id,"BEFORE_REMINDER");
        now=at(10);deliveries.dispatchBatch();assertEquals("SUPPRESSED",state(before));assertEquals(0,receipts(before).size());
        now=at(10).plusSeconds(600);catchup();long unsigned=mailId(id,"UNSIGNED_REMINDER");
        now=at(10).plusSeconds(900);catchup();deliveries.dispatchBatch();
        assertEquals("SUPPRESSED",state(unsigned));assertEquals(0,receipts(unsigned).size());
        received(mailId(id,"NO_SHOW_CANCELLED"),"记录一次违约");
        now=at(11);String signed=create(seat2,12,13,t1);now=at(12).minusSeconds(900);catchup();long signedMail=mailId(signed,"BEFORE_REMINDER");
        db.update("UPDATE reservation SET status='SIGNED',signed_at=?,sign_in_source='MANUAL' WHERE id=?",java.sql.Timestamp.from(now),signed);
        deliveries.dispatchBatch();assertEquals("SUPPRESSED",state(signedMail));assertEquals(0,receipts(signedMail).size());
    }
    @Test void defaultDisabledAndRecoveryOrOldAuditNeverBackfill() throws Exception {
        emailProperties.setEnabled(false);String id=create(seat1,10,11,t1);now=at(10).minusSeconds(900);catchup();long old=mailId(id,"BEFORE_REMINDER");
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM booking_email_delivery WHERE mock_email_id=?",Integer.class,old));
        emailProperties.setEnabled(true);mail.insertRecovery(a1,marker+"@example.invalid","test-only-code",com.fudan.reservation.util.Digests.sha256(marker),now);
        assertEquals(0,deliveries.dispatchBatch());assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM booking_email_delivery d JOIN mock_email m ON m.id=d.mock_email_id WHERE m.recipient_account_id=?",Integer.class,a1));
    }
    @Test void outboxAndAuditRollbackTogetherAndNoSmtpRunsBeforeCommit() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).minusSeconds(900);
        assertThrows(IllegalStateException.class,()->new TransactionTemplate(transactionManager).execute(tx->{
            due.catchUpFor(s1,null,now);assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM booking_email_delivery",Integer.class));
            throw new IllegalStateException("rollback fixture");
        }));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",Integer.class,id));
        assertEquals(0,deliveries.dispatchBatch());
    }
    @Test void connectionFailureRetriesWithoutRollingBackCancellation() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        try(ServerSocket failed=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))) {
            Thread breaker=new Thread(()->{try{failed.accept().close();}catch(IOException ignored){}});breaker.setDaemon(true);breaker.start();
            emailProperties.setPort(failed.getLocalPort());deliveries.dispatchBatch();
        }
        assertEquals("RETRY",state(mail));assertEquals("CANCELLED",db.queryForObject("SELECT status FROM reservation WHERE id=?",String.class,id));
        assertEquals(0,receipts(mail).size());emailProperties.setPort(12525);now=now.plusSeconds(1);deliveries.dispatchBatch();
        assertEquals("ACCEPTED",state(mail));received(mail,"记录一次违约");
    }
    @Test void explicitRejectionExhaustsBudgetAndGlobalAdminCanAuditRetry() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        fault("rejectCode",450);
        deliveries.dispatchBatch();assertEquals("RETRY",state(mail));now=now.plusSeconds(1);deliveries.dispatchBatch();assertEquals("FAILED",state(mail));
        String route="/admin/mock-emails/"+mail+"/delivery-retries",request=input("reason","已核对本机收件端，恢复后重试","acceptDuplicateRisk",false);
        assertEquals(403,action(route,request,t1).getResponse().getStatus());
        Files.write(mailbox().resolve("test-mode.json"),"{}".getBytes(StandardCharsets.UTF_8));
        assertEquals(200,action(route,request,admin).getResponse().getStatus());deliveries.dispatchBatch();assertEquals("ACCEPTED",state(mail));received(mail,"记录一次违约");
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE action_type='RETRY_BOOKING_EMAIL' AND object_id=?",Integer.class,mail));
        assertEquals(409,action(route,request,admin).getResponse().getStatus());
    }
    @Test void lostFinalAckPersistsUncertainAndExplicitDuplicateConsentIsRequired() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        fault("dropFinalAck",true);
        deliveries.dispatchBatch();assertEquals("UNCERTAIN",state(mail));assertEquals(1,receipts(mail).size());
        now=now.plusSeconds(3600);assertEquals(0,deliveries.dispatchBatch());assertEquals(1,receipts(mail).size());
        String route="/admin/mock-emails/"+mail+"/delivery-retries";
        assertEquals(409,action(route,input("reason","本机核对","acceptDuplicateRisk",false),admin).getResponse().getStatus());
        Files.write(mailbox().resolve("test-mode.json"),"{}".getBytes(StandardCharsets.UTF_8));
        assertEquals(200,action(route,input("reason","确认可能重复送达，显式再发","acceptDuplicateRisk",true),admin).getResponse().getStatus());
        deliveries.dispatchBatch();assertEquals("ACCEPTED",state(mail));assertEquals(2,receipts(mail).size());
    }
    @Test void expiredLeaseIsUncertainAndConcurrentDispatchDoesNotDoubleClaim() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        ExecutorService pool=Executors.newFixedThreadPool(2);try{
            Future<Integer> a=pool.submit(deliveries::dispatchBatch),b=pool.submit(deliveries::dispatchBatch);a.get();b.get();
        }finally{pool.shutdownNow();}assertEquals(1,receipts(mail).size());
        db.update("UPDATE booking_email_delivery SET status='SENDING',accepted_at=NULL,lease_token=?,lease_until=? WHERE mock_email_id=?",UUID.randomUUID().toString(),java.sql.Timestamp.from(now.minusSeconds(1)),mail);
        assertEquals(0,deliveries.dispatchBatch());assertEquals("UNCERTAIN",state(mail));assertEquals(1,receipts(mail).size());
    }
    @Test void concurrentFailedToUncertainCannotBypassExplicitDuplicateConsent() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        db.update("UPDATE booking_email_delivery SET status='FAILED' WHERE mock_email_id=?",mail);
        doAnswer(invocation->{
            invocation.callRealMethod();assertEquals("FAILED",state(mail));
            TransactionTemplate change=new TransactionTemplate(transactionManager);
            change.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            change.execute(tx->{db.update("UPDATE booking_email_delivery SET status='UNCERTAIN',last_error_code='SMTP_RESULT_UNKNOWN' WHERE mock_email_id=?",mail);return null;});
            return null;
        }).when(managementAccess).requireGlobal("notification.manage");
        assertEquals(409,action("/admin/mock-emails/"+mail+"/delivery-retries",input("reason","没有接受重复风险","acceptDuplicateRisk",false),admin).getResponse().getStatus());
        assertEquals("UNCERTAIN",state(mail));assertEquals(0,db.queryForObject("SELECT attempt_count FROM booking_email_delivery WHERE mock_email_id=?",Integer.class,mail));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE action_type='RETRY_BOOKING_EMAIL' AND object_id=?",Integer.class,mail));
    }
    @Test void delayedSmtpGreetingCrossingDeadlineSuppressesBeforeMessageBody() throws Exception { delayedGreeting(false); }
    @Test void signInWhileSmtpGreetingWaitsSuppressesBeforeMessageBody() throws Exception { delayedGreeting(true); }
    @Test void dispatcherSuspendsAnyCallerTransactionBeforeRealSmtpIo() throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).plusSeconds(900);catchup();long mail=mailId(id,"NO_SHOW_CANCELLED");
        java.util.concurrent.atomic.AtomicBoolean checked=new java.util.concurrent.atomic.AtomicBoolean();
        doAnswer(invocation->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());checked.set(true);return invocation.callRealMethod();})
                .when(smtpTransport).send(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any());
        new TransactionTemplate(transactionManager).execute(tx->{deliveries.dispatchBatch();return null;});
        assertTrue(checked.get());assertEquals("ACCEPTED",state(mail));received(mail,"记录一次违约");
    }
    void delayedGreeting(boolean signIn) throws Exception {
        String id=create(seat1,10,11,t1);now=at(10).minusSeconds(900);catchup();long mail=mailId(id,"BEFORE_REMINDER");
        if(!signIn) now=at(10).minusSeconds(1);
        CountDownLatch connected=new CountDownLatch(1),release=new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicBoolean bodySent=new java.util.concurrent.atomic.AtomicBoolean();
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try(ServerSocket receiver=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))) {
            emailProperties.setPort(receiver.getLocalPort());
            Future<?> server=pool.submit(()->{try(Socket socket=receiver.accept()) {
                socket.setSoTimeout(10000);connected.countDown();assertTrue(release.await(5,TimeUnit.SECONDS));
                BufferedReader input=new BufferedReader(new InputStreamReader(socket.getInputStream(),StandardCharsets.UTF_8));
                PrintWriter output=new PrintWriter(new OutputStreamWriter(socket.getOutputStream(),StandardCharsets.UTF_8),true);
                output.print("220 delayed-local-test ESMTP\r\n");output.flush();String line;boolean data=false;
                while((line=input.readLine())!=null) {
                    if(data) {if(line.equals(".")){output.print("250 Stored\r\n");output.flush();data=false;}continue;}
                    if(line.startsWith("QUIT")){output.print("221 Bye\r\n");output.flush();break;}
                    if(line.equals("DATA")){bodySent.set(true);data=true;output.print("354 Continue\r\n");}
                    else output.print("250 OK\r\n");output.flush();
                }
            }catch(Exception failure){throw new RuntimeException(failure);}});
            Future<Integer> send=pool.submit(deliveries::dispatchBatch);assertTrue(connected.await(5,TimeUnit.SECONDS));
            if(signIn) db.update("UPDATE reservation SET status='SIGNED',signed_at=?,sign_in_source='MANUAL' WHERE id=?",java.sql.Timestamp.from(now),id);
            else now=at(10);
            release.countDown();send.get(15,TimeUnit.SECONDS);server.get(15,TimeUnit.SECONDS);
            assertEquals("SUPPRESSED",state(mail));assertEquals("REMINDER_EXPIRED",db.queryForObject("SELECT last_error_code FROM booking_email_delivery WHERE mock_email_id=?",String.class,mail));assertFalse(bodySent.get());assertEquals(0,receipts(mail).size());
        } finally {release.countDown();emailProperties.setPort(12525);pool.shutdownNow();}
    }
}
