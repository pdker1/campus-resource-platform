package com.fudan.reservation.service.account.impl;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.account.*;
import com.fudan.reservation.entity.account.*;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.*;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.mapper.resource.DictionaryMapper;
import com.fudan.reservation.security.*;
import com.fudan.reservation.service.account.StudentService;
import com.fudan.reservation.util.*;
import com.fudan.reservation.validation.PasswordRules;
import com.fudan.reservation.vo.account.*;
import com.fudan.reservation.vo.resource.DepartmentView;
import org.springframework.dao.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import javax.validation.Validator;
import javax.validation.ConstraintViolation;
import java.io.*;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class StudentServiceImpl implements StudentService {
    private final StudentMapper students;
    private final AccountMapper accounts;
    private final DictionaryMapper dictionary;
    private final AccountSessionManager sessions;
    private final PasswordHasher passwords;
    private final PasswordBatchHasher batchHasher;
    private final OperationLogMapper audit;
    private final StudentCsvParser csv;
    private final Validator validator;
    private final TransactionTemplate transactions;
    public StudentServiceImpl(StudentMapper students,AccountMapper accounts,DictionaryMapper dictionary,AccountSessionManager sessions,
            PasswordHasher passwords,PasswordBatchHasher batchHasher,OperationLogMapper audit,StudentCsvParser csv,
            Validator validator,PlatformTransactionManager manager) {
        this.students=students;this.accounts=accounts;this.dictionary=dictionary;this.sessions=sessions;this.passwords=passwords;
        this.batchHasher=batchHasher;this.audit=audit;this.csv=csv;this.validator=validator;this.transactions=new TransactionTemplate(manager);
    }
    public PageResult<StudentView> list(StudentQuery query) {
        admin();Long department=Identifiers.optional(query.getDepartmentId());
        if(department!=null && dictionary.department(department)==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        String keyword=query.getKeyword()==null?null:"%"+query.getKeyword().replace("!","!!").replace("%","!%").replace("_","!_")+"%";
        long total=students.count(keyword,department,query.getQualificationStatus());
        return new PageResult<>(students.list(keyword,department,query.getQualificationStatus(),query.getPageSize(),
                ((long)query.getPageNo()-1)*query.getPageSize()),total,query.getPageNo(),query.getPageSize());
    }
    public StudentView detail(String id) {admin();return view(Identifiers.optional(id));}
    public StudentView create(StudentCreateInput input) {
        admin();PasswordRules.requireNew(input.getInitialPassword(),"initialPassword");validate(input,null,new ArrayList<>());
        Long department=Identifiers.optional(input.getDepartmentId());
        if(dictionary.department(department)==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        if(!accounts.studentNames(Collections.singletonList(input.getLoginName())).isEmpty())throw duplicate(Collections.emptyList());
        String hash=passwords.hash(input.getInitialPassword());
        try {
            return transactions.execute(status->{
                admin();
                try {
                    LoginAccount account=account(input,hash);accounts.insert(account);
                    StudentProfile profile=profile(input,account.getId());students.insert(profile);return view(profile.getId());
                } catch(DuplicateKeyException collision) {throw collision;}
                catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED,"本次学生登记未提交",null);}
            });
        } catch(DuplicateKeyException collision) {throw duplicate(Collections.emptyList());}
    }
    public int importCsv(MultipartFile file,String initialPassword) {
        admin();PasswordRules.requireNew(initialPassword,"initialPassword");
        List<StudentCsvParser.Record> records=csv.parse(read(file));Map<String,String> departmentIds=new HashMap<>();
        for(DepartmentView department:dictionary.departments())departmentIds.put(department.getName(),department.getId());
        List<StudentCreateInput> inputs=new ArrayList<>();List<Map<String,Object>> errors=new ArrayList<>();Map<String,List<Integer>> linesByName=new LinkedHashMap<>();
        for(StudentCsvParser.Record record:records) {
            List<String> fields=record.getFields();
            if(fields.size()!=4) {errors.add(error(record.getLine(),"file","每条记录必须恰好包含学号、姓名、所属院系、邮箱四列"));continue;}
            StudentCreateInput input=new StudentCreateInput();input.setLoginName(fields.get(0));input.setName(fields.get(1));
            input.setDepartmentId(departmentIds.get(fields.get(2)));input.setEmail(fields.get(3));input.setInitialPassword(initialPassword);
            validate(input,record.getLine(),errors);
            if(input.getDepartmentId()==null)errors.add(error(record.getLine(),"departmentId","所属院系不在预置资料中"));
            inputs.add(input);
            if(!input.getLoginName().trim().isEmpty() && input.getLoginName().codePointCount(0,input.getLoginName().length())<=32)
                linesByName.computeIfAbsent(input.getLoginName(),key->new ArrayList<>()).add(record.getLine());
        }
        List<Map<String,Object>> duplicates=new ArrayList<>();
        for(List<Integer> lines:linesByName.values())if(lines.size()>1)for(Integer line:lines)duplicates.add(error(line,"loginName","文件内学号重复"));
        duplicates.addAll(existingErrors(linesByName));errors.addAll(duplicates);
        if(!errors.isEmpty()) {if(!duplicates.isEmpty())throw duplicate(errors);throw csvError(errors);}
        List<String> hashes=batchHasher.hash(initialPassword,inputs.size());List<LoginAccount> accountRows=new ArrayList<>();
        for(int i=0;i<inputs.size();i++)accountRows.add(account(inputs.get(i),hashes.get(i)));
        try {
            transactions.execute(status->{
                admin();
                try {
                accounts.insertStudents(accountRows);
                Map<String,Long> ids=accounts.studentNames(new ArrayList<>(linesByName.keySet())).stream().collect(Collectors.toMap(LoginAccount::getLoginName,LoginAccount::getId));
                List<StudentProfile> profiles=new ArrayList<>();
                for(StudentCreateInput input:inputs) {
                    Long accountId=ids.get(input.getLoginName());if(accountId==null)throw new IllegalStateException("Missing newly inserted account");
                    profiles.add(profile(input,accountId));
                }
                students.insertBatch(profiles);return null;
                } catch(DuplicateKeyException collision) {throw collision;}
                catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED,"本次导入未提交，整批未导入",null);}
            });
        } catch(DuplicateKeyException collision) {
            // 事务已完整回滚后查明并发冲突，不返回部分成功或数据库异常文本。
            throw duplicate(existingErrors(linesByName));
        }
        return inputs.size();
    }
    private List<Map<String,Object>> existingErrors(Map<String,List<Integer>> lines) {
        List<Map<String,Object>> errors=new ArrayList<>();
        if(!lines.isEmpty())for(LoginAccount existing:accounts.studentNames(new ArrayList<>(lines.keySet())))
            for(Integer line:lines.get(existing.getLoginName()))errors.add(error(line,"loginName","学号已存在"));
        return errors;
    }
    private byte[] read(MultipartFile file) {
        if(file==null || file.isEmpty())throw csvError(Collections.singletonList(error(1,"file","请选择非空CSV文件")));
        if(file.getSize()>StudentCsvParser.MAX_BYTES)throw new BusinessException(ErrorCode.IMPORT_TOO_LARGE);
        try(InputStream stream=file.getInputStream();ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
            byte[] buffer=new byte[8192];int count,total=0;
            while((count=stream.read(buffer))!=-1) {total+=count;if(total>StudentCsvParser.MAX_BYTES)throw new BusinessException(ErrorCode.IMPORT_TOO_LARGE);bytes.write(buffer,0,count);}
            return bytes.toByteArray();
        } catch(IOException failure) {throw csvError(Collections.singletonList(error(1,"file","无法读取CSV文件，本批未导入")));}
    }
    public ManualResetResult resetPassword(String id,ManualResetInput input) {
        admin();PasswordRules.requireNew(input.getTemporaryPassword(),"temporaryPassword");
        if(!Boolean.TRUE.equals(input.getIdentityVerified()) || input.getReason()==null || input.getReason().trim().isEmpty())throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        StudentView original=view(Identifiers.optional(id));long accountId=Long.parseLong(original.getAccountId());
        String hash=passwords.hash(input.getTemporaryPassword());byte[] event=Digests.sha256("ADMIN_RESET_PASSWORD:"+UUID.randomUUID());
        try {
            return transactions.execute(status->{
                LoginAccount target=accounts.lock(accountId);
                if(target==null || !"STUDENT".equals(target.getAccountType()))throw new BusinessException(ErrorCode.NOT_FOUND);
                StudentProfile profile=students.lock(Long.parseLong(original.getId()));
                if(profile==null || profile.getAccountId()!=accountId)throw new BusinessException(ErrorCode.NOT_FOUND);
                LoginAccount operator=admin();
                try {
                    if(accounts.resetStudentPassword(accountId,hash,target.getCredentialVersion())!=1)throw new BusinessException(ErrorCode.CONFLICT);
                    audit.insertManualReset(operator.getId(),accountId,target.getLoginName(),input.getReason(),event,Instant.now());
                } catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED,"本次密码重置未提交，请核对后重试",null);}
                return resetResult(view(Long.parseLong(original.getId())));
            });
        } catch(BusinessException known) {throw known;}
        catch(RuntimeException unclear) {
            try {if(audit.eventExists(event)>0)return resetResult(view(Long.parseLong(original.getId())));}catch(RuntimeException unavailable) {/* 不能确认时不自动重复重置。 */}
            throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE,"重置结果尚未确认，请核对操作记录，不要重复重置",Collections.singletonMap("resultUncertain",true));
        }
    }
    private ManualResetResult resetResult(StudentView student) {ManualResetResult result=new ManualResetResult();result.setStudent(student);result.setLoginRequired(true);return result;}
    private LoginAccount account(StudentCreateInput input,String hash) {
        LoginAccount account=new LoginAccount();account.setAccountType("STUDENT");account.setLoginName(input.getLoginName());account.setEmail(input.getEmail());
        account.setPasswordHash(hash);account.setMustChangePassword(true);account.setCredentialVersion(0L);return account;
    }
    private StudentProfile profile(StudentCreateInput input,Long accountId) {
        StudentProfile profile=new StudentProfile();profile.setAccountId(accountId);profile.setName(input.getName());profile.setDepartmentId(Identifiers.optional(input.getDepartmentId()));profile.setQualificationStatus("ENABLED");return profile;
    }
    private StudentView view(Long id) {StudentView student=id==null?null:students.view(id);if(student==null)throw new BusinessException(ErrorCode.NOT_FOUND);return student;}
    private LoginAccount admin() {LoginAccount account=sessions.currentAccount();if(!"ADMIN".equals(account.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);return account;}
    private void validate(StudentCreateInput input,Integer line,List<Map<String,Object>> errors) {
        List<Map<String,Object>> found=new ArrayList<>();
        for(ConstraintViolation<StudentCreateInput> violation:validator.validate(input)) {
            String field=violation.getPropertyPath().toString();if(line!=null && "departmentId".equals(field) && input.getDepartmentId()==null)continue;
            found.add(error(line,field,violation.getMessage()));
        }
        if(line==null && !found.isEmpty())throw new BusinessException(ErrorCode.INVALID_PARAMETER,"参数校验失败",Collections.singletonMap("fieldErrors",found));errors.addAll(found);
    }
    private Map<String,Object> error(Integer line,String field,String message) {
        Map<String,Object> error=new LinkedHashMap<>();if(line!=null)error.put("rowNo",line);error.put("field",field);error.put("message",message);return error;
    }
    private BusinessException csvError(List<Map<String,Object>> errors) {
        List<Map<String,Object>> sorted=new ArrayList<>(errors);sorted.sort(Comparator.comparingInt(value->((Number)value.getOrDefault("rowNo",0)).intValue()));
        return new BusinessException(ErrorCode.INVALID_CSV,"CSV存在错误，整批未导入",Collections.singletonMap("fieldErrors",sorted));
    }
    private BusinessException duplicate(List<Map<String,Object>> errors) {return new BusinessException(ErrorCode.DUPLICATE_STUDENT,"学号已存在，整批未导入",errors.isEmpty()?null:Collections.singletonMap("fieldErrors",errors));}
}
