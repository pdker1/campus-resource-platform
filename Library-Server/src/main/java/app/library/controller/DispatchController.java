package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.DispatchService;
import app.library.util.ResMap;
import lombok.Data;
import org.springframework.web.bind.annotation.*;

import javax.annotation.Resource;
import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;

@RestController
public class DispatchController {
    @Resource private DispatchService service;

    @Data public static class Technician {
        @NotBlank(message = "请输入维修人员账号") private String username;
    }

    @Data @lombok.EqualsAndHashCode(callSuper = true)
    public static class Permission extends Technician {
        @NotNull(message = "请选择授权或收回") private Boolean enabled;
    }

    @GetMapping("admin/work-orders")
    public Object board(@RequestAttribute("userId") String actor) throws MyException {
        return ResMap.ok(service.board(actor));
    }

    @PostMapping("admin/work-orders/technicians")
    public Object authorize(@RequestAttribute("userId") String actor, @Valid @RequestBody Permission input)
            throws MyException {
        service.authorize(actor, input.getUsername(), input.getEnabled());
        return ResMap.ok();
    }

    @PostMapping("admin/work-orders/{id}/assign")
    public Object assign(@RequestAttribute("userId") String actor, @PathVariable String id,
                         @Valid @RequestBody Technician input) throws MyException {
        service.assign(actor, id, input.getUsername());
        return ResMap.ok();
    }

    @PostMapping("admin/work-orders/dispatch/{id}/withdraw")
    public Object withdraw(@RequestAttribute("userId") String actor, @PathVariable String id) throws MyException {
        service.withdraw(actor, id);
        return ResMap.ok();
    }

    @GetMapping("student/work-orders/assigned")
    public Object assigned(@RequestAttribute("userId") String actor) throws MyException {
        return ResMap.ok(service.assigned(actor));
    }
}
