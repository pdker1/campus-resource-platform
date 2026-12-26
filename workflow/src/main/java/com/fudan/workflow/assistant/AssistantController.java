package com.fudan.workflow.assistant;

import com.fudan.workflow.ApiResponse;
import org.springframework.web.bind.annotation.*;

import javax.validation.Valid;

@RestController
@RequestMapping("/api/v1/workflow/assistant")
public class AssistantController {
    private final AssistantService service;

    public AssistantController(AssistantService service) {
        this.service = service;
    }

    @PostMapping("/interpretations")
    public ApiResponse<AssistantInterpretation> interpret(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @Valid @RequestBody AssistantInterpretRequest request) {
        return ApiResponse.success(service.interpret(request, authorization));
    }
}
