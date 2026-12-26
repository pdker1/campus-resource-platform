package com.fudan.reservation.service.account;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.vo.account.*;
import org.springframework.web.multipart.MultipartFile;

public interface StudentService {
    PageResult<StudentView> list(StudentQuery query);
    StudentView detail(String id);
    StudentView create(StudentCreateInput input);
    int importCsv(MultipartFile file,String initialPassword);
    ManualResetResult resetPassword(String id,ManualResetInput input);
}
