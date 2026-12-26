package com.fudan.reservation.dto.resource;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

public class SeatCreateInput {
    @NotNull @Min(1) @Max(4294967295L)
    private Long rowNo;
    @NotNull @Min(1) @Max(4294967295L)
    private Long columnNo;
    @NotNull
    private Boolean hasPower;
    @CharacterLength(max = 20)
    private String seatCode;
    public Long getRowNo() { return rowNo; }
    public void setRowNo(Long value) { this.rowNo = value; }
    public Long getColumnNo() { return columnNo; }
    public void setColumnNo(Long value) { this.columnNo = value; }
    public Boolean getHasPower() { return hasPower; }
    public void setHasPower(Boolean value) { this.hasPower = value; }
    public String getSeatCode() { return seatCode; }
    public void setSeatCode(String value) { this.seatCode = value; }
}
