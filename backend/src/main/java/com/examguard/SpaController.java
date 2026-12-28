package com.examguard;

import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * Serves the bundled React SPA index.html for client-side routes when running
 * the combined single-container image. Never intercepts /api/** or static assets.
 */
@Controller
public class SpaController {
    private static final ClassPathResource INDEX = new ClassPathResource("static/index.html");

    @GetMapping(value = { "/", "/login", "/register", "/exams", "/students", "/results", "/exam/{attemptId:\\d+}" },
            produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<ClassPathResource> index() {
        if (!INDEX.exists()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(INDEX);
    }
}
