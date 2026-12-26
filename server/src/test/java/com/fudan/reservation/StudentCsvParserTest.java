package com.fudan.reservation;

import com.fudan.reservation.util.StudentCsvParser;
import com.fudan.reservation.exception.BusinessException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class StudentCsvParserTest {
    final StudentCsvParser parser=new StudentCsvParser();
    final String header="学号,姓名,所属院系,邮箱\r\n";
    @Test void bomQuotesAndMultilineFieldsKeepOriginalValuesAndPhysicalLines() {
        List<StudentCsvParser.Record> rows=parser.parse(("\uFEFF"+header+"001,\"张,三\",计算机科学技术学院,a@example.edu\r\n002,\"李\r\n\"\"四\"\"\",数学科学学院,b@example.edu\r\n003,王五,新闻学院,c@example.edu\r\n").getBytes(StandardCharsets.UTF_8));
        assertEquals(3,rows.size());assertEquals("001",rows.get(0).getFields().get(0));assertEquals("张,三",rows.get(0).getFields().get(1));
        assertEquals("李\r\n\"四\"",rows.get(1).getFields().get(1));assertEquals(5,rows.get(2).getLine());
    }
    @Test void malformedUtf8AndQuotesAreRejected() {
        assertThrows(BusinessException.class,()->parser.parse(new byte[]{(byte)0xc3,0x28}));
        assertThrows(BusinessException.class,()->parser.parse((header+"001,\"未闭合,x,a@example.edu").getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,()->parser.parse((header+"001,\"姓名\"x,x,a@example.edu").getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,()->parser.parse((header+"001,姓\"名,x,a@example.edu").getBytes(StandardCharsets.UTF_8)));
    }
    @Test void exactHeaderAndDataPresenceAreRequired() {
        assertThrows(BusinessException.class,()->parser.parse(new byte[0]));
        assertThrows(BusinessException.class,()->parser.parse(header.getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,()->parser.parse("姓名,学号,所属院系,邮箱\na,1,d,a@b.edu".getBytes(StandardCharsets.UTF_8)));
    }
    @Test void recordLimitCountsLogicalRecordsAndByteLimitIsExact() {
        StringBuilder csv=new StringBuilder(header);for(int i=0;i<1000;i++)csv.append(i).append(",姓名,院系,a@example.edu\n");
        assertEquals(1000,parser.parse(csv.toString().getBytes(StandardCharsets.UTF_8)).size());
        csv.append("1001,姓名,院系,a@example.edu\n");
        assertEquals(11007,assertThrows(BusinessException.class,()->parser.parse(csv.toString().getBytes(StandardCharsets.UTF_8))).getErrorCode().getCode());
        assertEquals(11007,assertThrows(BusinessException.class,()->parser.parse(new byte[1048577])).getErrorCode().getCode());
    }
}
