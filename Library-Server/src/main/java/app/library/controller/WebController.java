package app.library.controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import app.library.util.ResMap;
@RestController
public class WebController {
    @GetMapping("/")
    public Object index() { return ResMap.ok("图书馆座位预约服务已启动，请通过网页端访问"); }
}
