package com.fudan.reservation.vo.account;


public class ManualResetResult {
    private StudentView student;
    private boolean loginRequired;
    public StudentView getStudent() { return student; }
    public void setStudent(StudentView value) { this.student = value; }
    public boolean getLoginRequired() { return loginRequired; }
    public void setLoginRequired(boolean value) { this.loginRequired = value; }
}
