package com.schooldesk.server.exception;

import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.dto.ApiError;
import com.schooldesk.server.service.log.AuditLogService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);
    private final AuditLogService auditLogService;

    public GlobalExceptionHandler(AuditLogService auditLogService) {
        this.auditLogService = auditLogService;
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ApiError> handleStatus(ResponseStatusException ex) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        int code = status == null ? ex.getStatusCode().value() : status.value();
        String msg = ex.getReason() == null ? "Request could not be completed." : ex.getReason();
        return ResponseEntity.status(code).body(ApiError.of(code, "REQUEST_ERROR", msg));
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiError> handleDenied(AccessDeniedException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORBIDDEN", "You do not have permission to perform this action."));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpected(Exception ex) {
        log.error("Unhandled server exception", ex);
        try {
            auditLogService.recordSystem(LogCategory.ERROR, "server", "SYSTEM",
                    "UNHANDLED_ERROR", "api", ex.getClass().getSimpleName(), "ERROR",
                    ex.getMessage() == null ? "Unexpected error" : ex.getMessage());
        } catch (Exception ignored) {
        }
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiError.of(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again."));
    }
}
