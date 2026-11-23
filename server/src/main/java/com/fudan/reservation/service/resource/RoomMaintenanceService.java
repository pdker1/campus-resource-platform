package com.fudan.reservation.service.resource;

import com.fudan.reservation.vo.resource.MaintenanceSourceView;

public interface RoomMaintenanceService {
    MaintenanceSourceView read(String roomId, String workOrderId);
    MaintenanceSourceView change(String roomId, String workOrderId, String state);
}
