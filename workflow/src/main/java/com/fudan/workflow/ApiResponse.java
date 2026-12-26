package com.fudan.workflow;

public class ApiResponse<T> {
    public final int code;
    public final String message;
    public final T data;

    public ApiResponse(int code, String message, T data) {
        this.code = code;
        this.message = message;
        this.data = data;
    }

    public static <T> ApiResponse<T> success(T data) {
        return new ApiResponse<>(0, "成功", data);
    }
}
