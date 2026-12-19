package com.patrickdd.admin.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.servlet.config.annotation.CorsRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer

@Configuration
class WebConfig {

    @Bean
    fun corsConfiguration(): WebMvcConfigurer{
        return object : WebMvcConfigurer {
            override fun addCorsMappings(registry: CorsRegistry) {
                registry.addMapping("/api/v1/**")
                    .allowedOriginPatterns(
                        "https://*.patrickdd.com",
                        "https://patrickdd.com",
                        "https://*.patrickdumdum.com",
                        "https://patrickdumdum.com",
                        "http://localhost:4200"
                    )
                    .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
                    .allowedHeaders("*")
            }
        }
    }
}