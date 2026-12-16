package com.fudan.workflow.assistant;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

public class AssistantInterpretRequest {
    @NotBlank(message = "请输入要办理的内容")
    @Size(max = 2500, message = "单次输入不得超过2500个字符")
    private String text;

    @Size(max = 2000, message = "草稿上下文过长")
    private String context;

    public String getText() { return text; }
    public void setText(String text) { this.text = text; }
    public String getContext() { return context; }
    public void setContext(String context) { this.context = context; }
}
