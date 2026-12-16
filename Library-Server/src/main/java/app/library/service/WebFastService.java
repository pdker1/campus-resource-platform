package app.library.service;

import app.library.dao.*;
import app.library.entity.receive.*;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import app.library.util.ResMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import javax.annotation.Resource;
import java.util.*;

@Service
public class WebFastService {
    @Resource private JdbcTemplate jdbc;
    @Resource private UserSchoolDao memberships;
    @Resource private WebReservationService reservations;
    @Resource private RoomRestrictions restrictions;
    public Object get(String id) { return ResMap.ok(jdbc.queryForList("SELECT f.*,s.name AS seatName,r.name AS roomName,l.name AS libraryName FROM receive_fast f JOIN library_seat s ON s.seat_id=f.seat_id JOIN library_room r ON r.room_id=f.room_id JOIN library l ON l.library_id=f.library_id WHERE f.user_id=?",id)); }

    @Transactional(rollbackFor=Exception.class)
    public Object save(String id,String seatId,boolean open) throws MyException {
        UserSchool member=memberships.queryByUserId(id);
        if (member==null) throw new MyException("请先绑定学校");
        if (!open) { jdbc.update("UPDATE receive_fast SET `open`=false WHERE user_id=?",id);return ResMap.ok(); }
        List<Map<String,Object>> seats=jdbc.queryForList("SELECT s.room_id,s.repair,r.library_id,l.school_id FROM library_seat s JOIN library_room r ON r.room_id=s.room_id JOIN library l ON l.library_id=r.library_id WHERE s.seat_id=? FOR UPDATE",seatId);
        if(seats.isEmpty() || !member.getSchoolId().equals(seats.get(0).get("school_id")) || Boolean.TRUE.equals(seats.get(0).get("repair"))) throw new MyException("座位无效或正在维护");
        if(jdbc.queryForObject("SELECT COUNT(*) FROM receive_fast WHERE seat_id=? AND `open`=true AND user_id<>?",Integer.class,seatId,id)>0)throw new MyException("该座位已设置自动预约，请选择其他座位");
        Map<String,Object> seat=seats.get(0);
        restrictions.checkOpen((String) seat.get("room_id"));
        jdbc.update("INSERT INTO receive_fast (user_id,school_id,library_id,room_id,seat_id,`open`) VALUES (?,?,?,?,?,true) ON DUPLICATE KEY UPDATE library_id=VALUES(library_id),room_id=VALUES(room_id),seat_id=VALUES(seat_id),`open`=true",id,member.getSchoolId(),seat.get("library_id"),seat.get("room_id"),seatId);
        return ResMap.ok();
    }

    public void runDaily() {
        List<Map<String,Object>> settings=jdbc.queryForList("SELECT * FROM receive_fast WHERE `open`=true");
        for(Map<String,Object> setting:settings) {
            for(int idx=0;idx<7;idx++) {
                ReceiveItemPost item=new ReceiveItemPost((String)setting.get("library_id"),(String)setting.get("room_id"),(String)setting.get("seat_id"),false,idx);
                try { reservations.reserve(Collections.singletonList(item),(String)setting.get("user_id")); }
                catch(MyException ignored) { /* A conflict or a closed period is skipped; other periods remain eligible. */ }
            }
        }
    }
}
