package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.WorkOrderService;
import app.library.util.ResMap;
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
}
