package com.fudan.reservation.vo.account;

/** Minimal current appointment fact; no email, password or role catalog. */
public class RepairAssigneeView {
    public final String accountId;
    public final String name;
    public RepairAssigneeView(String accountId,String name) {this.accountId=accountId;this.name=name;}
}
