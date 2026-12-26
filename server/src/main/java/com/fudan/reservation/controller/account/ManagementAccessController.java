package com.fudan.reservation.controller.account;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.security.ManagementPermission;
import com.fudan.reservation.service.account.ManagementAccessService;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import javax.validation.Valid;
import com.fudan.reservation.dto.account.ManagementInputs.*;
import java.util.*;

@RestController
@RequestMapping("/api/v1/admin/access")
@ManagementPermission("access.manage")
public class ManagementAccessController {
    private final ManagementAccessService service;
    public ManagementAccessController(ManagementAccessService service) {this.service=service;}
    @GetMapping("/permissions") public ApiResponse<List<Map<String,Object>>> catalog() {return ApiResponse.success(service.catalog());}
    @GetMapping("/roles") public ApiResponse<List<Map<String,Object>>> roles() {return ApiResponse.success(service.roles());}
    @PostMapping("/roles") public ResponseEntity<ApiResponse<Map<String,Object>>> createRole(@Valid @RequestBody RoleInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(service.saveRole(null,input)));
    }
    @PutMapping("/roles/{id}") public ApiResponse<Map<String,Object>> role(@PathVariable String id,@Valid @RequestBody RoleInput input) {return ApiResponse.success(service.saveRole(id,input));}
    @GetMapping("/accounts") public ApiResponse<PageResult<Map<String,Object>>> accounts(@Valid PageQuery query) {return ApiResponse.success(service.accounts(query));}
    @PostMapping("/accounts") public ResponseEntity<ApiResponse<Map<String,Object>>> account(@Valid @RequestBody AccountInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(service.createAccount(input)));
    }
    @PutMapping("/accounts/{id}/grants") public ApiResponse<Map<String,Object>> grants(@PathVariable String id,@Valid @RequestBody GrantInput input) {return ApiResponse.success(service.assign(id,input));}

}
