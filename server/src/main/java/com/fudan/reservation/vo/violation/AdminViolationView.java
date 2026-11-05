package com.fudan.reservation.vo.violation;
public class AdminViolationView extends ViolationView {
    private String loginName;
    private String studentName;
    public String getLoginName() {return loginName;}
    public void setLoginName(String value) {this.loginName=value;}
    public String getStudentName() {return studentName;}
    public void setStudentName(String value) {this.studentName=value;}
}
