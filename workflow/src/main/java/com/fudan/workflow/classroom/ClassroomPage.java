package com.fudan.workflow.classroom;

import java.util.List;

public class ClassroomPage {
    public final List<ClassroomApplication> items;
    public final long total;
    public final int pageNo,pageSize;
    public ClassroomPage(List<ClassroomApplication> items,long total,int pageNo,int pageSize) {
        this.items=items;this.total=total;this.pageNo=pageNo;this.pageSize=pageSize;
    }
}
