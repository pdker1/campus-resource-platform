package app.library.controller;

import app.library.exceptions.MyException;
import app.library.service.RepairWorkflow;
import app.library.service.RoomRestrictions;
import app.library.util.ResMap;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import javax.annotation.Resource;

@RestController
public class RoomRestrictionController {
    @Resource private RepairWorkflow workflow;
    @Resource private RoomRestrictions restrictions;

    // The HTTP boundary precedes the shared transaction. No open DB locks across HTTP.
    @Transactional(rollbackFor = Exception.class)
    @PostMapping("student/room-restrictions/{id}/{action:start|accept}")
    public Object update(@RequestAttribute("userId") String actor, @PathVariable String id,
                         @PathVariable RepairWorkflow.Action action, @RequestParam int phase) throws MyException {
        String room = workflow.move(actor, id, action, phase, null);
        restrictions.change(room, id, action == RepairWorkflow.Action.start);
        return ResMap.ok();
    }
}
