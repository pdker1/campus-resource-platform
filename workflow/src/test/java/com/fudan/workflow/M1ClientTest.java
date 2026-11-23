package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class M1ClientTest {
    MockRestServiceServer server;
    M1Client client;
    final String base = "http://m1.example";

    @BeforeEach
    void prepare() {
        RestTemplate http = new RestTemplate();
        server = MockRestServiceServer.bindTo(http).build();
        client = new M1Client(http, new ObjectMapper(), base, "test-only-service-token");
    }

    @Test
    void studentMaintenanceIsADefiniteConflictInsteadOfAnUncertainGatewayError() {
        server.expect(requestTo(base + "/api/v1/student/rooms/10"))
                .andExpect(header("Authorization", "Bearer student"))
                .andRespond(withStatus(HttpStatus.CONFLICT).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":12004,\"message\":\"维修中\",\"data\":null}"));
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> client.validateRoom("10", new M1Client.UserIdentity("2", "STUDENT", "student"), "Bearer student"));
        assertEquals(409, error.status);
        assertEquals(12004, error.code);
        server.verify();
    }

    @Test
    void archivedAdminRoomResponseCannotCreateAnUnstartableOrder() {
        server.expect(requestTo(base + "/api/v1/admin/rooms/10"))
                .andRespond(withSuccess("{\"code\":0,\"data\":{\"id\":\"10\",\"resourceStatus\":\"ARCHIVED\"}}", MediaType.APPLICATION_JSON));
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> client.validateRoom("10", new M1Client.UserIdentity("1", "ADMIN", "admin", java.util.Collections.singletonMap("repair.process",new M1Client.RoomScope(true,java.util.Collections.emptySet()))), "Bearer admin"));
        assertEquals(409, error.status);
        assertEquals(12003, error.code);
        server.verify();
    }

    @Test
    void hiddenStudentRoomRemainsIndistinguishableFromMissingRoom() {
        server.expect(requestTo(base + "/api/v1/student/rooms/10"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":10004,\"message\":\"private room name\",\"data\":null}"));
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> client.validateRoom("10", new M1Client.UserIdentity("2", "STUDENT", "student"), "Bearer student"));
        assertEquals(404, error.status);
        assertEquals("空间不存在或无权访问", error.getMessage());
        server.verify();
    }

    @Test
    void archivedMaintenanceWriteIsARejectedCommand() {
        server.expect(requestTo(base + "/internal/v1/rooms/10/maintenance-orders/M3-order"))
                .andExpect(method(HttpMethod.PUT)).andExpect(header("X-Service-Token", "test-only-service-token"))
                .andRespond(withStatus(HttpStatus.CONFLICT).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":12003,\"message\":\"archived\",\"data\":null}"));
        assertThrows(M1Client.RemoteRejected.class, () -> client.write("10", "M3-order", "IN_REPAIR"));
        server.verify();
    }

    @Test
    void gatewayFailureRemainsUncertainForSameOrderReconciliation() {
        server.expect(requestTo(base + "/internal/v1/rooms/10/maintenance-orders/M3-order"))
                .andRespond(withStatus(HttpStatus.BAD_GATEWAY).contentType(MediaType.TEXT_HTML).body("gateway failed"));
        assertThrows(M1Client.RemoteFailure.class, () -> client.write("10", "M3-order", "IN_REPAIR"));
        server.verify();
    }
}
