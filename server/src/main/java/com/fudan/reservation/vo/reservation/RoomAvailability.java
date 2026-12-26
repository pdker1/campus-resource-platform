package com.fudan.reservation.vo.reservation;

public class RoomAvailability {
    private com.fudan.reservation.vo.resource.RoomView room;
    private long freeSeatCount;
    private long seatCount;
    public com.fudan.reservation.vo.resource.RoomView getRoom() { return room; }
    public void setRoom(com.fudan.reservation.vo.resource.RoomView value) { this.room = value; }
    public long getFreeSeatCount() { return freeSeatCount; }
    public void setFreeSeatCount(long value) { this.freeSeatCount = value; }
    public long getSeatCount() { return seatCount; }
    public void setSeatCount(long value) { this.seatCount = value; }
}
