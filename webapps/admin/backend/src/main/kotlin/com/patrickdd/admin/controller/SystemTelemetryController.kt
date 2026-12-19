package com.patrickdd.admin.controller

import com.patrickdd.admin.dto.SystemTelemetryDto
import com.patrickdd.admin.service.SystemTelemetryService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/system")
class SystemTelemetryController(
    private val systemTelemetryService: SystemTelemetryService
) {

    @GetMapping("/telemetry")
    fun getSystemTelemetry(): SystemTelemetryDto {
        return systemTelemetryService.collectTelemetry()
    }
}
