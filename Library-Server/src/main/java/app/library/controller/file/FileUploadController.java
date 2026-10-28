package app.library.controller.file;

import org.springframework.util.StringUtils;
import app.library.exceptions.MyException;
import app.library.util.ResMap;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.File;
import java.util.UUID;

@RestController
@Setter
@Configuration
@ConfigurationProperties(prefix = "document")
public class FileUploadController {
    @Resource
    private HttpServletRequest request;
    private HttpServletResponse response;

    private String uploadDir;

    @RequestMapping("/upload")
    @ResponseBody
    public Object upload(@org.springframework.web.bind.annotation.RequestParam("file") MultipartFile file) throws Exception {
        if (file.isEmpty()) throw new MyException(MyException.STATUS.requestErr);
        System.out.println("图像的原始名称为:" + file.getOriginalFilename());
        System.out.println("上传文件的类型为:" + file.getContentType());
        String fileName = saveFile(file);
        if (StringUtils.isEmpty(fileName)) {
            return ResMap.error();
        }
        return ResMap.ok(fileName);
    }

    public String saveFile(MultipartFile item) throws Exception {//将文件保存到本地
        if (item.getSize() > 8 * 1024 * 1024 || item.getOriginalFilename() == null
                || !item.getOriginalFilename().toLowerCase(java.util.Locale.ROOT).matches(".*\\.(png|jpg|jpeg|webp|gif)$")) throw new MyException("仅支持8MB以内的图片文件");
        File path = new File(uploadDir);
        if (!path.exists()) {//如果当前目录不存在
            path.mkdirs();
        }
        String fileName = UUID.randomUUID().toString();
        String originalFilename = item.getOriginalFilename();
        int i = originalFilename.indexOf('.');
        if (i < 0) throw new MyException(MyException.STATUS.requestErr);
        fileName = fileName + originalFilename.substring(i);
        File file = new File(uploadDir + "/" + fileName);
        item.transferTo(file);//将此图像保存到file本地
        return "download/" + fileName;
    }
}
