package com.fudan.reservation.vo.reservation;

public class SeatMapView {
    private com.fudan.reservation.vo.resource.RoomView room;
    private java.time.LocalDate usageDate;
    private java.time.Instant startAt;
    private java.time.Instant endAt;
    private java.util.List<SeatAvailability> seats;
    public com.fudan.reservation.vo.resource.RoomView getRoom() { return room; }
    public void setRoom(com.fudan.reservation.vo.resource.RoomView value) { this.room = value; }
    public java.time.LocalDate getUsageDate() { return usageDate; }
    public void setUsageDate(java.time.LocalDate value) { this.usageDate = value; }
    public java.time.Instant getStartAt() { return startAt; }
    public void setStartAt(java.time.Instant value) { this.startAt = value; }
    public java.time.Instant getEndAt() { return endAt; }
    public void setEndAt(java.time.Instant value) { this.endAt = value; }
    public java.util.List<SeatAvailability> getSeats() { return seats; }
    public void setSeats(java.util.List<SeatAvailability> value) { this.seats = value; }
}
