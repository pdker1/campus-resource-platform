package app.library.service.schedule;
import app.library.service.WebFastService;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import javax.annotation.Resource;
@Service
@EnableScheduling
public class ReceiveSchedule {
    @Resource private WebFastService fast;
    @Scheduled(cron="0 0 19 * * ?", zone="Asia/Shanghai")
    public void reserveTomorrow() { fast.runDaily(); }
}
