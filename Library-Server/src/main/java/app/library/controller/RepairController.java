package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.RepairWorkflow;
import app.library.service.RepairWorkflow.Action;
import app.library.util.ResMap;
import lombok.Data;
import org.springframework.http.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import javax.validation.constraints.NotNull;
import java.util.Map;

@RestController
public class RepairController {
    @Resource private RepairWorkflow workflow;
    private final RestTemplate rooms;

    public RepairController() {
        SimpleClientHttpRequestFactory client = new SimpleClientHttpRequestFactory();
        client.setConnectTimeout(1500);
        client.setReadTimeout(5000);
        rooms = new RestTemplate(client);
    }

    @Data public static class Change {
        @NotNull(message = "请刷新工单") private Integer phase;
        private String note;
    }

    @PostMapping("student/work-orders/{id}/{action:start|finish|accept|reject}")
    public Object change(@PathVariable String id, @PathVariable Action action, @Valid @RequestBody Change change,
                         HttpServletRequest request) throws MyException {
        if (action == Action.finish || action == Action.reject) {
            workflow.move((String)request.getAttribute("userId"), id, action, change.phase, change.note);
            return ResMap.ok();
        }
        // M1 and M3 share a runtime. Do not derive a destination from Host or forwarded headers.
        HttpHeaders headers = new HttpHeaders();
        headers.set("token", request.getHeader("token"));
        try {
            return rooms.postForObject("http://127.0.0.1:" + request.getLocalPort() +
                "/student/room-restrictions/{id}/{action}?phase={phase}",
                new HttpEntity<Void>(headers), Map.class, id, action.name(), change.phase);
        } catch (RestClientException error) {
            throw new MyException(503, "无法确认阅览室状态，请刷新工单后再试");
        }
    }
}
