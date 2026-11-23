package com.fudan.workflow;

import java.util.List;

public class RepairPage {
    public final List<RepairOrder> items;
    public final long total;
    public final int pageNo;
    public final int pageSize;

    public RepairPage(List<RepairOrder> items, long total, int pageNo, int pageSize) {
        this.items = items;
        this.total = total;
        this.pageNo = pageNo;
        this.pageSize = pageSize;
    }
}
