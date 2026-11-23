package com.fudan.reservation.controller.account;

import com.fudan.reservation.common.*;
import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.service.account.StudentService;
import com.fudan.reservation.vo.account.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import javax.servlet.http.*;
import javax.validation.Valid;
import java.util.*;

@com.fudan.reservation.security.ManagementPermission("student.read")
@RestController
@RequestMapping("/api/v1/admin")
public class StudentController {
    private final StudentService students;
    private final com.fudan.reservation.service.account.StudentQualificationService qualifications;
    public StudentController(StudentService students,com.fudan.reservation.service.account.StudentQualificationService qualifications) {this.students=students;this.qualifications=qualifications;}
    @GetMapping("/students") public ApiResponse<PageResult<StudentView>> list(@Valid StudentQuery query) {return ApiResponse.success(students.list(query));}
    @com.fudan.reservation.security.ManagementPermission("student.manage")
    @PatchMapping("/students/{id}/qualification") public ApiResponse<StudentView> disable(@PathVariable String id,@RequestBody QualificationInput input) {return ApiResponse.success(qualifications.disable(id,input.getQualificationStatus()));}
    @GetMapping("/students/{id}") public ApiResponse<StudentView> detail(@PathVariable String id) {return ApiResponse.success(students.detail(id));}
    @com.fudan.reservation.security.ManagementPermission("student.manage")
    @PostMapping("/students") public ResponseEntity<ApiResponse<StudentView>> create(@Valid @RequestBody StudentCreateInput input) {return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(students.create(input)));}
    @com.fudan.reservation.security.ManagementPermission("student.manage")
    @PostMapping(value="/student-imports",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<Map<String,Integer>>> importCsv(@Valid @ModelAttribute StudentImportInput input,HttpServletRequest request) throws Exception {
        Map<String,Integer> counts=new HashMap<>();for(Part part:request.getParts())counts.merge(part.getName(),1,Integer::sum);
        if(request.getQueryString()!=null || counts.size()!=2 || counts.getOrDefault("file",0)!=1 || counts.getOrDefault("initialPassword",0)!=1)
            throw new BusinessException(ErrorCode.INVALID_PARAMETER,"仅接受file和initialPassword各一个表单部分，不接受额外字段或URL参数",null);
        int count=students.importCsv(input.getFile(),input.getInitialPassword());
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(Collections.singletonMap("importedCount",count)));
    }
    @com.fudan.reservation.security.ManagementPermission("student.manage")
    @PostMapping("/students/{id}/password-resets") public ApiResponse<ManualResetResult> reset(@PathVariable String id,@Valid @RequestBody ManualResetInput input) {return ApiResponse.success(students.resetPassword(id,input));}
}
