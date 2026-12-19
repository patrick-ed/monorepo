package com.patrickdd.admin.controller

import com.patrickdd.admin.dto.ContainerStatusResponseDto
import com.patrickdd.admin.service.DockerContainerService
import com.patrickdd.admin.service.DockerProxyUnavailableException
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/containers")
class ContainerController(
    private val dockerContainerService: DockerContainerService
) {

    @GetMapping
    fun getContainers(
        @RequestParam(defaultValue = "false") refresh: Boolean
    ): ContainerStatusResponseDto {
        return dockerContainerService.getContainers(forceRefresh = refresh)
    }

    @ExceptionHandler(DockerProxyUnavailableException::class)
    fun handleProxyUnavailable(ex: DockerProxyUnavailableException): ResponseEntity<Map<String, String>> {
        val body = mapOf("error" to (ex.message ?: "Docker socket proxy unavailable"))
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body)
    }
}
