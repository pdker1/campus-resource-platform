package com.fudan.workflow;

public class WorkflowException extends RuntimeException {
    public final int status;
    public final int code;

    public WorkflowException(int status, int code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
