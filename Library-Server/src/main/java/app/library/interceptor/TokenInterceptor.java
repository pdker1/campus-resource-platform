package app.library.interceptor;

import app.library.config.JwtConfig;
import app.library.dao.UserSchoolDao;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.method.HandlerMethod;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.Arrays;

@Component
public class TokenInterceptor implements HandlerInterceptor {
    @Resource private JwtConfig jwt;
    @Resource private StringRedisTemplate redis;
    @Resource private UserSchoolDao memberships;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (!(handler instanceof HandlerMethod)) return true;
        String uri = request.getRequestURI();
        if (uri.startsWith("/download/") && "GET".equals(request.getMethod())) return true;
        if (Arrays.asList("/auth/login", "/auth/register", "/auth/schools", "/error", "/").contains(uri)) return true;
        String token = request.getHeader("token");
        if (token == null || token.isEmpty()) throw new MyException(401, "请先登录");
        String id = jwt.getUsernameFromToken(token);
        if (!token.equals(redis.opsForValue().get(id + ":token")) || jwt.isTokenExpired(token))
            throw new MyException(401, "登录已过期，请重新登录");
        request.setAttribute("userId", id);
        if (uri.startsWith("/student/") || Arrays.asList("/auth/me", "/auth/logout", "/auth/password").contains(uri)) return true;
        UserSchool membership = memberships.queryByUserId(id);
        if (membership == null || !Boolean.TRUE.equals(membership.getManagement()))
            throw new MyException(403, "该操作需要管理员权限");
        return true;
    }
}
