package com.fudan.workflow.classroom;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import java.time.Instant;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class ClassroomM1ClientTest {
    MockRestServiceServer server;M1Client client;ClassroomApplication a;
    @BeforeEach void setup() {
        RestTemplate http=new RestTemplate();server=MockRestServiceServer.bindTo(http).build();client=new M1Client(http,new ObjectMapper(),"http://m1.example","test-only-token");
        a=new ClassroomApplication();a.id="M2-"+UUID.randomUUID();a.roomId="1";a.applicantAccountId="10";a.initialReviewerAccountId="20";a.finalReviewerAccountId="30";
        a.submittedAt=Instant.parse("2031-05-06T00:00:00Z");a.startAt=Instant.parse("2031-05-07T02:00:00Z");a.endAt=Instant.parse("2031-05-07T08:00:00Z");a.deadlineAt=Instant.parse("2031-05-07T00:00:00Z");
    }
    String path(){return "http://m1.example/internal/v1/rooms/1/classroom-applications/"+a.id;}
    String active(String effective){return "{\"code\":0,\"data\":{\"applicationId\":\""+a.id+"\",\"roomId\":\"1\",\"sourceModule\":\"M2\",\"state\":\"ACTIVE\",\"applicantAccountId\":\"10\",\"startAt\":\""+a.startAt+"\",\"endAt\":\""+a.endAt+"\",\"deadlineAt\":\""+a.deadlineAt+"\",\"effectiveAt\":\""+effective+"\",\"releasedAt\":null}}";}
    @Test void identityKeepsApplicationEligibilitySeparateFromStudentManagementAndPasswordState() {
        server.expect(requestTo("http://m1.example/api/v1/auth/me")).andExpect(header("Authorization","Bearer example"))
                .andRespond(withSuccess("{\"code\":0,\"data\":{\"accountId\":\"10\",\"accountType\":\"STUDENT\",\"name\":\"Student\",\"permissions\":[],\"permissionScopes\":{},\"classroomApplicationEligible\":true,\"mustChangePassword\":true}}",MediaType.APPLICATION_JSON));
        M1Client.UserIdentity identity=client.identity("Bearer example");assertTrue(identity.classroomApplicationEligible);assertTrue(identity.mustChangePassword);assertFalse(identity.isAdmin());assertTrue(identity.permissions.isEmpty());server.verify();
    }
    @Test void activeWriteUsesTheExactStablePayloadAndDedicatedServiceHeader() {
        server.expect(requestTo(path())).andExpect(method(HttpMethod.PUT)).andExpect(header("X-Service-Token","test-only-token"))
                .andExpect(jsonPath("$.state").value("ACTIVE")).andExpect(jsonPath("$.initialReviewerAccountId").value("20"))
                .andExpect(jsonPath("$.submittedAt").value(a.submittedAt.toString())).andExpect(jsonPath("$.deadlineAt").value(a.deadlineAt.toString()))
                .andRespond(withSuccess(active("2031-05-06T12:00:00Z"),MediaType.APPLICATION_JSON));
        assertEquals("ACTIVE",client.writeClassroom(a,"ACTIVE",false).state);server.verify();
    }
    @Test void conditionalReleaseCanReturnTheEarlierActiveFactInsteadOfCancellingIt() {
        server.expect(requestTo(path())).andExpect(method(HttpMethod.PUT)).andExpect(content().json("{\"state\":\"RELEASED\",\"onlyIfNeverActivated\":true}",true))
                .andRespond(withSuccess(active("2031-05-06T12:00:00Z"),MediaType.APPLICATION_JSON));
        assertEquals("ACTIVE",client.writeClassroom(a,"RELEASED",true).state);server.verify();
    }
    @Test void anUnknownGetAndAnEmptyReleaseTombstoneHaveDifferentMeanings() {
        server.expect(requestTo(path())).andExpect(method(HttpMethod.GET)).andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON).body("{\"code\":10004,\"data\":null}"));
        assertNull(client.readClassroom(a));server.verify();server.reset();
        server.expect(requestTo(path())).andRespond(withSuccess("{\"code\":0,\"data\":{\"applicationId\":\""+a.id+"\",\"roomId\":\"1\",\"sourceModule\":\"M2\",\"state\":\"RELEASED\",\"effectiveAt\":null,\"releasedAt\":\"2031-05-07T00:00:00Z\"}}",MediaType.APPLICATION_JSON));
        M1Client.ClassroomRemoteState receipt=client.writeClassroom(a,"RELEASED",true);assertEquals("RELEASED",receipt.state);assertNull(receipt.effectiveAt);server.verify();
    }
    @Test void anActiveAtOrAfterDeadlineOrWithMismatchedContentCannotBePromoted() {
        server.expect(requestTo(path())).andRespond(withSuccess(active(a.deadlineAt.toString()),MediaType.APPLICATION_JSON));assertThrows(M1Client.RemoteFailure.class,()->client.readClassroom(a));server.verify();server.reset();
        server.expect(requestTo(path())).andRespond(withSuccess(active("2031-05-06T12:00:00Z").replace("\"roomId\":\"1\"","\"roomId\":\"2\""),MediaType.APPLICATION_JSON));assertThrows(M1Client.RemoteFailure.class,()->client.readClassroom(a));server.verify();
    }
    @Test void deadlineAndPersonalConflictsRemainDistinctFromUncertainServerFailure() {
        server.expect(requestTo(path())).andRespond(withStatus(HttpStatus.CONFLICT).contentType(MediaType.APPLICATION_JSON).body("{\"code\":14003,\"data\":null}"));assertEquals(14003,assertThrows(M1Client.RemoteRejected.class,()->client.writeClassroom(a,"ACTIVE",false)).code);server.verify();server.reset();
        server.expect(requestTo(path())).andRespond(withStatus(HttpStatus.CONFLICT).contentType(MediaType.APPLICATION_JSON).body("{\"code\":14001,\"data\":null}"));assertEquals(14001,assertThrows(M1Client.RemoteRejected.class,()->client.writeClassroom(a,"ACTIVE",false)).code);server.verify();server.reset();
        server.expect(requestTo(path())).andRespond(withServerError());assertThrows(M1Client.RemoteFailure.class,()->client.writeClassroom(a,"ACTIVE",false));server.verify();
    }
}
