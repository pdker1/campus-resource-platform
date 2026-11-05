package com.fudan.reservation.dto.violation;
public class ViolationQuery extends com.fudan.reservation.dto.common.PageQuery {
    private String studentId;
    private String revoked;
    public String getStudentId() {return studentId;}
    public void setStudentId(String value) {this.studentId=value;}
    public String getRevoked() {return revoked;}
    public void setRevoked(String value) {this.revoked=value;}
}
