package com.fudan.reservation.vo.account;



public class SessionView {
    private String token;
    private String tokenType;
    private IdentityView identity;
    public String getToken() { return token; }
    public void setToken(String value) { this.token = value; }
    public String getTokenType() { return tokenType; }
    public void setTokenType(String value) { this.tokenType = value; }
    public IdentityView getIdentity() { return identity; }
    public void setIdentity(IdentityView value) { this.identity = value; }
}
