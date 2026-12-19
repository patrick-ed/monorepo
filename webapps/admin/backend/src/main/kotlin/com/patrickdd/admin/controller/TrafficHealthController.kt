package com.patrickdd.admin.controller

import com.patrickdd.admin.dto.TrafficHealthDto
import com.patrickdd.admin.service.NginxLogParserService
import com.patrickdd.admin.service.ServiceHealthProbeService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant

@RestController
@RequestMapping("/api/v1/monitoring")
class TrafficHealthController(
    private val serviceHealthProbeService: ServiceHealthProbeService,
    private val nginxLogParserService: NginxLogParserService
) {

    @GetMapping("/traffic-health")
    fun getTrafficHealth(): TrafficHealthDto {
        val services = serviceHealthProbeService.probeAll()
        val logSummary = nginxLogParserService.parseLogs()

        return TrafficHealthDto(
            timestamp = Instant.now(),
            logVolumeAvailable = logSummary.logVolumeAvailable,
            logSourcePath = logSummary.logSourcePath,
            services = services,
            trafficByHost = logSummary.trafficByHost,
            recentErrors = logSummary.recentErrors
        )
    }
}
