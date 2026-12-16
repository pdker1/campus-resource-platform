package app.library.service;

import app.library.exceptions.MyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import javax.annotation.Resource;
import java.util.List;

@Service
public class RoomRestrictions {
    @Resource private JdbcTemplate jdbc;

    public boolean blocked(String roomId) {
        return !jdbc.queryForList("SELECT 1 FROM m1_room_restriction WHERE room_id=? AND released_at IS NULL LIMIT 1",
            roomId).isEmpty();
    }

    public List<String> affectedRooms(String userId) {
        return jdbc.queryForList("SELECT DISTINCT h.room_id FROM m1_room_restriction h " +
            "JOIN receive_item r ON r.room_id=h.room_id WHERE h.released_at IS NULL AND r.user_id=? " +
            "AND r.receive_date>=CURRENT_DATE", String.class, userId);
    }

    // Call after locking the library_room row. Current read also sees a hold committed while waiting.
    public void checkOpen(String room) throws MyException {
        if (!jdbc.queryForList("SELECT source_id FROM m1_room_restriction " +
                "WHERE room_id=? AND released_at IS NULL LIMIT 1 FOR UPDATE", room).isEmpty())
            throw new MyException("阅览室维修中，暂不可预约");
    }

    public void change(String room, String order, boolean start) throws MyException {
        if (jdbc.queryForList("SELECT room_id FROM library_room WHERE room_id=? FOR UPDATE", room).isEmpty())
            throw new MyException(409,"阅览室已变更，请联系管理员");
        if (start) {
            jdbc.update("INSERT INTO m1_room_restriction (source_module,source_id,room_id) VALUES ('M3',?,?)",
                order, room);
        } else if (jdbc.update("UPDATE m1_room_restriction SET released_at=NOW(6) " +
                "WHERE source_module='M3' AND source_id=? AND room_id=? AND released_at IS NULL", order, room)!=1) {
            throw new MyException(409, "未找到对应维修限制，验收已回滚");
        }
    }
}
