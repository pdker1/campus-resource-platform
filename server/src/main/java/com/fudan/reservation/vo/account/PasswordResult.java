package com.fudan.reservation.vo.account;



public class PasswordResult {
    private boolean passwordChanged;
    private boolean loginRequired;
    public boolean getPasswordChanged() { return passwordChanged; }
    public void setPasswordChanged(boolean value) { this.passwordChanged = value; }
    public boolean getLoginRequired() { return loginRequired; }
    public void setLoginRequired(boolean value) { this.loginRequired = value; }
}
