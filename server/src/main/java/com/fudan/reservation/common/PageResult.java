package com.fudan.reservation.common;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class PageResult<T> {
    private final List<T> items;
    private final long total;
    private final int pageNo;
    private final int pageSize;

    public PageResult(List<T> items, long total, int pageNo, int pageSize) {
        if (items == null || total < 0 || pageNo < 1 || pageSize < 1 || pageSize > 100) {
            throw new IllegalArgumentException("Invalid pagination result");
        }
        this.items = Collections.unmodifiableList(new ArrayList<>(items));
        this.total = total;
        this.pageNo = pageNo;
        this.pageSize = pageSize;
    }

    public List<T> getItems() { return items; }
    public long getTotal() { return total; }
    public int getPageNo() { return pageNo; }
    public int getPageSize() { return pageSize; }
}
