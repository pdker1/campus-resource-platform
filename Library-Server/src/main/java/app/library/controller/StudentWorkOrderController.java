package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.WorkOrderService;
import app.library.util.ResMap;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Data;
import org.springframework.web.bind.annotation.*;

import javax.annotation.Resource;
import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

@RestController
@RequestMapping("student/work-orders")
public class StudentWorkOrderController {
    @Resource private WorkOrderService orders;

    @Data
    public static class Report {
        @NotBlank(message = "请选择阅览室")
        @Size(max = 100, message = "阅览室编号无效")
        private String roomId;

        @NotBlank(message = "请填写故障描述")
        @Size(max = 500, message = "故障描述最多 500 字")
        private String description;
    }

    @PostMapping
    public Object report(@RequestAttribute("userId") String student, @Valid @RequestBody Report input)
            throws MyException {
        return ResMap.ok(orders.report(student, input.roomId, input.description));
    }

    @GetMapping
    public Object mine(@RequestAttribute("userId") String student) throws MyException {
        return ResMap.ok(orders.mine(student));
    }

    @PostMapping("{id}/rating")
    public Object rate(@RequestAttribute("userId") String student, @PathVariable String id,
                       @RequestBody JsonNode input) throws MyException {
        JsonNode stars = input.path("stars");
        if (!stars.isIntegralNumber() || !stars.canConvertToInt() || stars.intValue() < 1 || stars.intValue() > 5)
            throw new MyException("请选择 1 至 5 星");
        orders.rate(student, id, stars.intValue());
        return ResMap.ok();
    }
}
