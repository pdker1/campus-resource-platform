package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
public class StudentQuery extends com.fudan.reservation.dto.common.PageQuery {
    @CharacterLength(max=100)
    private String keyword;
    @Pattern(regexp="[1-9][0-9]{0,18}")
    private String departmentId;
    @Pattern(regexp="ENABLED|DISABLED")
    private String qualificationStatus;
    public String getKeyword() { return keyword; }
    public void setKeyword(String value) { this.keyword = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getQualificationStatus() { return qualificationStatus; }
    public void setQualificationStatus(String value) { this.qualificationStatus = value; }
}
