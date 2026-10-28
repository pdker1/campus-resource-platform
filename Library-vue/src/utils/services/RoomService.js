import http from '../http';

export default {
    saveLayout: (data) => http.post('api/room/layout', data),
    queryRooms: (libraryId) => http.get("api/room/rooms", { libraryId }),
    queryRoomByTime: (roomId, today, idx) =>
        http.get("api/room/time", {
            roomId,
            today,
            idx,
        }),
    queryRoom: (roomId) => http.get("api/room/id/" + roomId),
    insertRoom: (data) => http.post("api/room", data),
    updateRoom: (data) => http.put("api/room", data),
    deleteRoom: (roomId) => http.delete("api/room", { roomId }),

}
