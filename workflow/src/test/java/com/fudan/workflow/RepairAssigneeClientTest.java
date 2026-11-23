package com.fudan.workflow;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import java.net.SocketTimeoutException;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class RepairAssigneeClientTest {
    final String base="http://m1.example",authorization="Bearer dispatcher-unit",path="/api/v1/admin/rooms/10/repair-assignees/3";
    MockRestServiceServer server;M1Client client;
    @BeforeEach void setUp(){RestTemplate http=new RestTemplate();server=MockRestServiceServer.bindTo(http).build();client=new M1Client(http,new ObjectMapper(),base,"test-only-internal-token");}
    void response(String body){server.expect(requestTo(base+path)).andRespond(withSuccess(body,MediaType.APPLICATION_JSON));}
    @Test void currentAssigneeUsesTheDispatchersBearerAndOnlyNeedsTheMinimalM1Fields() throws Exception {
        server.expect(requestTo(base+path)).andExpect(method(HttpMethod.GET)).andExpect(header("Authorization",authorization))
                .andExpect(request->assertFalse(request.getHeaders().containsKey("X-Service-Token")))
                .andRespond(withSuccess("{\"code\":0,\"data\":{\"accountId\":\"3\",\"name\":\"technician\"}}",MediaType.APPLICATION_JSON));
        M1Client.Assignee assignee=client.repairAssignee("10","3",authorization);assertEquals("3",assignee.accountId);assertEquals("technician",assignee.name);JsonNode output=new ObjectMapper().valueToTree(assignee);assertEquals(2,output.size());server.verify();
    }
    @Test void upstreamPrivateFieldsAreNotCopiedIntoTheCandidateProjection() {
        response("{\"code\":0,\"data\":{\"accountId\":\"3\",\"name\":\"technician\",\"email\":\"private@example.invalid\",\"roleIds\":[\"9\"]}}");
        JsonNode output=new ObjectMapper().valueToTree(client.repairAssignee("10","3",authorization));assertEquals(2,output.size());assertFalse(output.has("email"));assertFalse(output.has("roleIds"));server.verify();
    }
    @Test void anUnavailableCandidateIsAStablePrivacyPreserving404() {
        server.expect(requestTo(base+path)).andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON).body("{\"code\":10004,\"message\":\"private account details\",\"data\":null}"));
        WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(404,error.status);assertEquals(10004,error.code);assertEquals("该教室当前无此可派维修员",error.getMessage());server.verify();
    }
    @Test void aRevokedDispatcherRemainsForbiddenRatherThanBecomingAGatewayRetry() {
        server.expect(requestTo(base+path)).andRespond(withStatus(HttpStatus.FORBIDDEN).contentType(MediaType.APPLICATION_JSON).body("{\"code\":10003,\"message\":\"internal role information\"}"));
        WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(403,error.status);assertEquals(10003,error.code);assertFalse(error.getMessage().contains("internal role"));server.verify();
    }
    @Test void anExpiredBearerRemainsUnauthenticated() {
        server.expect(requestTo(base+path)).andRespond(withStatus(HttpStatus.UNAUTHORIZED).contentType(MediaType.APPLICATION_JSON).body("{\"code\":10002}"));
        assertEquals(401,assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization)).status);server.verify();
    }
    @Test void anArchivedRoomIsADefiniteConflict() {
        server.expect(requestTo(base+path)).andRespond(withStatus(HttpStatus.CONFLICT).contentType(MediaType.APPLICATION_JSON).body("{\"code\":12003,\"message\":\"private room information\"}"));
        WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(409,error.status);assertEquals(12003,error.code);server.verify();
    }
    @Test void aGatewayFailureDoesNotPretendTheCandidateIsIneligible() {
        server.expect(requestTo(base+path)).andRespond(withStatus(HttpStatus.BAD_GATEWAY).contentType(MediaType.TEXT_HTML).body("gateway internal diagnostic"));
        WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(503,error.status);assertEquals(10007,error.code);assertFalse(error.getMessage().contains("diagnostic"));server.verify();
    }
    @Test void aTransportTimeoutRemainsAnUnconfirmedQualification() {
        server.expect(requestTo(base+path)).andRespond(withException(new SocketTimeoutException("private endpoint")));
        WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(503,error.status);assertFalse(error.getMessage().contains("private endpoint"));server.verify();
    }
    @Test void mismatchedMissingOrMalformedCandidateDataFailsClosed() {
        for(String data:new String[]{"{}","null","{\"accountId\":\"4\",\"name\":\"other\"}","{\"accountId\":\"3\"}","{\"accountId\":\"3\",\"name\":false}"}){
            server.reset();response("{\"code\":0,\"data\":"+data+"}");WorkflowException error=assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization));assertEquals(503,error.status);assertEquals(10007,error.code);server.verify();
        }
    }
    @Test void accountIdentifiersMustRemainStringsAcrossTheHttpBoundary() {
        response("{\"code\":0,\"data\":{\"accountId\":3,\"name\":\"technician\"}}");
        assertEquals(503,assertThrows(WorkflowException.class,()->client.repairAssignee("10","3",authorization)).status);server.verify();
    }
}
