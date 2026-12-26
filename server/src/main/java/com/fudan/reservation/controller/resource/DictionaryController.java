package com.fudan.reservation.controller.resource;

import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.service.resource.ResourceService;
import com.fudan.reservation.vo.resource.*;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/api/v1/dictionaries")
public class DictionaryController {
    private final ResourceService resources;
    public DictionaryController(ResourceService resources) { this.resources=resources; }
    @GetMapping("/campuses") public ApiResponse<List<CampusView>> campuses() { return ApiResponse.success(resources.campuses()); }
    @GetMapping("/buildings") public ApiResponse<List<BuildingView>> buildings(@RequestParam(required=false) String campusId) { return ApiResponse.success(resources.buildings(campusId)); }
    @GetMapping("/floors") public ApiResponse<List<FloorView>> floors(@RequestParam(required=false) String buildingId) { return ApiResponse.success(resources.floors(buildingId)); }
    @GetMapping("/departments") public ApiResponse<List<DepartmentView>> departments() { return ApiResponse.success(resources.departments()); }
}
