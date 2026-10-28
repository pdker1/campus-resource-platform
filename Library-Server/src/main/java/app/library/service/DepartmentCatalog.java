package app.library.service;

import app.library.exceptions.MyException;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

@Component
public class DepartmentCatalog {
    private final Set<String> allowed = new HashSet<>();

    public DepartmentCatalog() throws IOException {
        try (InputStream source = new ClassPathResource("config/departments.json").getInputStream()) {
            JSONArray groups = JSON.parseObject(StreamUtils.copyToString(source,StandardCharsets.UTF_8)).getJSONArray("groups");
            for (int i=0;i<groups.size();i++) {
                JSONArray options = groups.getJSONObject(i).getJSONArray("options");
                for (int j=0;j<options.size();j++) allowed.add(options.getString(j));
            }
        }
    }

    public String normalize(String requested, String existing) throws MyException {
        if (requested==null) return null;
        String selected=requested.trim();
        if (selected.isEmpty() || allowed.contains(selected) || selected.equals(existing)) return selected;
        throw new MyException("请从下拉列表选择所属院系");
    }
}
