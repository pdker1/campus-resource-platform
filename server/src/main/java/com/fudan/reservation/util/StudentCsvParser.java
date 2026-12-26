package com.fudan.reservation.util;

import com.fudan.reservation.exception.*;
import org.springframework.stereotype.Component;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;

/** 有界UTF-8 CSV解析；保留原文与物理起始行号，不按换行或逗号直接拆字段。 */
@Component
public class StudentCsvParser {
    public static final int MAX_BYTES=1048576;
    public static final int MAX_RECORDS=1000;
    public static final class Record {
        private final int line;
        private final List<String> fields;
        Record(int line,List<String> fields) {this.line=line;this.fields=Collections.unmodifiableList(fields);}
        public int getLine() {return line;}
        public List<String> getFields() {return fields;}
    }
    public List<Record> parse(byte[] bytes) {
        if(bytes.length>MAX_BYTES) throw new BusinessException(ErrorCode.IMPORT_TOO_LARGE);
        String text;
        try {text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException failure) {throw invalid(1,"文件必须使用有效UTF-8编码");}
        if(text.startsWith("\uFEFF"))text=text.substring(1);
        List<Record> records=new ArrayList<>();List<String> fields=new ArrayList<>();StringBuilder field=new StringBuilder();
        boolean quoted=false,closed=false,started=false;int line=1,startLine=1;
        for(int i=0;i<text.length();i++) {
            char value=text.charAt(i);
            if(quoted) {
                if(value=='"') {
                    if(i+1<text.length() && text.charAt(i+1)=='"') {field.append('"');i++;}
                    else {quoted=false;closed=true;}
                } else {
                    field.append(value);
                    if(value=='\r') {if(i+1<text.length() && text.charAt(i+1)=='\n')field.append(text.charAt(++i));line++;}
                    else if(value=='\n')line++;
                }
                continue;
            }
            if(value=='"') {
                if(closed || started || field.length()>0)throw invalid(line,"CSV引号位置不正确");
                quoted=true;started=true;
            } else if(value==',') {fields.add(field.toString());field.setLength(0);closed=false;started=false;}
            else if(value=='\r' || value=='\n') {
                fields.add(field.toString());add(records,new Record(startLine,fields));fields=new ArrayList<>();field.setLength(0);closed=false;started=false;
                if(value=='\r' && i+1<text.length() && text.charAt(i+1)=='\n')i++;
                startLine=++line;
            } else {
                if(closed)throw invalid(line,"CSV闭合引号后只能是分隔符或换行");
                field.append(value);started=true;
            }
        }
        if(quoted)throw invalid(line,"CSV引号未闭合");
        if(started || closed || field.length()>0 || !fields.isEmpty()) {fields.add(field.toString());add(records,new Record(startLine,fields));}
        if(records.isEmpty() || !records.get(0).fields.equals(Arrays.asList("学号","姓名","所属院系","邮箱"))) throw invalid(1,"CSV首行及列顺序必须为：学号,姓名,所属院系,邮箱");
        if(records.size()==1)throw invalid(2,"CSV至少需要一条学生记录");
        return new ArrayList<>(records.subList(1,records.size()));
    }
    private void add(List<Record> records,Record record) {
        if(records.size()>=MAX_RECORDS+1)throw new BusinessException(ErrorCode.IMPORT_TOO_LARGE);
        records.add(record);
    }
    private BusinessException invalid(int row,String message) {
        Map<String,Object> error=new LinkedHashMap<>();error.put("rowNo",row);error.put("field","file");error.put("message",message);
        return new BusinessException(ErrorCode.INVALID_CSV,"CSV内容不符合要求，整批未导入",Collections.singletonMap("fieldErrors",Collections.singletonList(error)));
    }
}
