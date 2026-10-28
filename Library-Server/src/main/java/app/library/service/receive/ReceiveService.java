package app.library.service.receive;

import org.springframework.util.StringUtils;
import app.library.dao.ReceiveItemDao;
import app.library.entity.receive.ReceiveItem;
import app.library.entity.receive.ReceiveItemPost;
import app.library.entity.receive.ReceiveItemResponse;
import app.library.entity.tools.RedisTool;
import app.library.entity.user.UserOnline;
import app.library.exceptions.MyException;
import app.library.service.library.LibraryRoomService;
import app.library.service.library.LibrarySeatService;
import app.library.service.library.LibraryService;
import app.library.service.user.UserInfoService;
import app.library.service.user.UserOnlineService;
import app.library.util.ResMap;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.time.DateUtils;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.util.*;
import java.util.concurrent.TimeUnit;

/**
 * (ReceiveOrder)表服务实现类
 *
 * @since 2023-03-17 16:43:01
 */
@Service("receiveService")
@Slf4j
@Transactional
public class ReceiveService {
    @Resource private app.library.service.WebReservationService webReservations;
    @Resource
    private ReceiveItemDao receiveItemDao;
    @Resource
    private UserInfoService userInfoService;

    @Resource
    private UserOnlineService userOnlineService;
    @Resource
    private LibraryService libraryService;
    @Resource
    private LibraryRoomService libraryRoomService;
    @Resource
    private LibrarySeatService librarySeatService;
    @Resource
    private RedisTool redisTool;


    /**
     * 提交预约订单
     *
     * @param receiveItemPosts 数据
     * @return 实体
     */
    @Transactional
    public Map<String, Object> receive(List<ReceiveItemPost> receiveItemPosts, String userId) throws MyException { return webReservations.reserve(receiveItemPosts,userId); }

    /**
     * 取消预约
     *
     * @param userId    用户Id
     * @param receiveId 预约Id
     * @return 实体
     * @throws MyException w
     */
    public Map<String, Object> cancel(String userId, String receiveId) throws MyException { return webReservations.cancel(userId,receiveId); }

    /**
     * 获取用户的行程计划
     *
     * @param userId 用户Id
     * @return 实体
     * @throws MyException ms
     */
    public Map<String, Object> schedule(String userId) throws MyException {
        log.info(userId + " 正在获取行程计划");
        // 先查询所有
        List<ReceiveItemResponse> items = (List<ReceiveItemResponse>) this.queryAll(userId).get("data");
        Date now = new Date();
        // 时间Idx
        int timeIndex = 0;
        int today = 0;
        if (now.getHours() < 10) {
            timeIndex = 0;
        } else if (now.getHours() >= 22) {
            // 第二天
            timeIndex = 0;
            today = 1;
        } else {
            timeIndex = (now.getHours() - 8) / 2;
        }
        // 要展现的时间 年月日
        Date date = new Date(now.getYear(), now.getMonth(), now.getDate() + today);
        List<ReceiveItemResponse> responseItems = new ArrayList<>();
        for (ReceiveItemResponse item : items) {
            // 比这个时间早，直接继续 日期早或index小
            if (item.getReceiveDate().before(date) || (item.getReceiveDate().equals(date) && item.getTimeIdx() < timeIndex)) {
                continue;
            }
            responseItems.add(item);
        }
        // 排序
        Collections.sort(responseItems);
        return ResMap.ok(responseItems);

    }

    /**
     * 获取用户的所有预约
     *
     * @param userId 用户Id
     * @return 实体
     * @throws MyException ms
     */
    public Map<String, Object> queryAll(String userId) throws MyException {
        log.info(userId + "查询所有记录");
        // 先查询所有
        List<ReceiveItem> items = this.receiveItemDao.queryByUserId(userId);
        List<ReceiveItemResponse> responseItems = new ArrayList<>();
        for (ReceiveItem item : items) {
            // 构建
            ReceiveItemResponse responseItem = new ReceiveItemResponse(item);
            // date
            String ddate = (item.getReceiveDate().getMonth() + 1) + "月" + item.getReceiveDate().getDate() + "日";
            // 获取名字
            String libraryName = this.libraryService.queryInfo(item.getLibraryId()).getName();
            String roomName = this.libraryRoomService.queryInfo(item.getRoomId()).getName();
            String seatName = this.librarySeatService.queryInfo(item.getSeatId()).getName();
            responseItem.setDate(ddate);
            responseItem.setLibraryName(libraryName);
            responseItem.setRoomName(roomName);
            responseItem.setSeatName(seatName);
            responseItems.add(responseItem);
        }
        // 排序
        Collections.sort(responseItems);
        return ResMap.ok(responseItems);
    }


    /**
     * 通过房间Id获取全部预约
     *
     * @param receiveItem 实体
     */

    public Map<String, Object> queryAllByLimit(ReceiveItem receiveItem, Integer page, Integer size) throws MyException {
        PageRequest pageRequest = PageRequest.of(page, size, Sort.by("receiveDate").descending());
        long total = this.receiveItemDao.count(receiveItem);
        List<ReceiveItem> receiveItems = this.receiveItemDao.queryAllByLimit(receiveItem, pageRequest);
        List<ReceiveItemResponse> receiveItemResponses = new ArrayList<>();
        for (ReceiveItem item : receiveItems) {
            ReceiveItemResponse receiveItemResponse = new ReceiveItemResponse(item);
            // 名字
            receiveItemResponse.setNickName(userInfoService.queryById(item.getUserId()).getNickName());
            // 状态
            UserOnline userOnline = (UserOnline) userOnlineService.queryById(item.getUserId()).get("data");
            receiveItemResponse.setOnline(userOnline.getOnline());

            // 图书馆
            receiveItemResponse.setLibraryName(this.libraryService.queryInfo(item.getLibraryId()).getName());
            // 图书室
            receiveItemResponse.setRoomName(this.libraryRoomService.queryInfo(item.getRoomId()).getName());
            // 椅子
            receiveItemResponse.setSeatName(this.librarySeatService.queryInfo(item.getSeatId()).getName());
            // 时间
            receiveItemResponse.setDate(item.getReceiveDate().getMonth() + 1 + "月" + item.getReceiveDate().getDate() + "日");
            receiveItemResponses.add(receiveItemResponse);
        }
        Collections.sort(receiveItemResponses);
        Collections.reverse(receiveItemResponses);
        PageImpl<ReceiveItemResponse> res = new PageImpl<>(receiveItemResponses, pageRequest, total);
        return ResMap.ok(res);
    }

}
