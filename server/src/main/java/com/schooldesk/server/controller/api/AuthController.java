package com.schooldesk.server.controller.api;

import com.schooldesk.common.dto.AuthDtos.ActivationLinkResponse;
import com.schooldesk.common.dto.AuthDtos.ActivationStatusResponse;
import com.schooldesk.common.dto.AuthDtos.AuthTokenResponse;
import com.schooldesk.common.dto.AuthDtos.ChangePasswordRequest;
import com.schooldesk.common.dto.AuthDtos.CompleteActivationRequest;
import com.schooldesk.common.dto.AuthDtos.LoginRequest;
import com.schooldesk.common.dto.AuthDtos.OtpChallengeResponse;
import com.schooldesk.common.dto.AuthDtos.RecoveryChangePasswordRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryConfirmNewEmailRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryRequestNewEmailRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryStartRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryVerifyOtpRequest;
import com.schooldesk.common.dto.AuthDtos.RecoveryVerifyResponse;
import com.schooldesk.common.dto.AuthDtos.ResendOtpRequest;
import com.schooldesk.common.dto.AuthDtos.SimpleMessageResponse;
import com.schooldesk.common.dto.AuthDtos.StaffActivationStartRequest;
import com.schooldesk.common.dto.AuthDtos.StaffActivationSubmitFutureEmailRequest;
import com.schooldesk.common.dto.AuthDtos.StaffActivationVerifyCodeRequest;
import com.schooldesk.common.dto.AuthDtos.StudentParentActivationStartRequest;
import com.schooldesk.common.dto.AuthDtos.UserSession;
import com.schooldesk.common.dto.AuthDtos.VerifyOtpRequest;
import com.schooldesk.server.security.AuthenticatedUser;
import com.schooldesk.server.service.auth.ActivationService;
import com.schooldesk.server.service.auth.AuthService;
import com.schooldesk.server.service.auth.RecoveryService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AuthService authService;
    private final ActivationService activationService;
    private final RecoveryService recoveryService;

    public AuthController(
            AuthService authService,
            ActivationService activationService,
            RecoveryService recoveryService
    ) {
        this.authService = authService;
        this.activationService = activationService;
        this.recoveryService = recoveryService;
    }

    @PostMapping("/login")
    public AuthTokenResponse login(@RequestBody LoginRequest req, HttpServletRequest http) {
        return authService.login(req, http.getRemoteAddr());
    }

    @PostMapping("/verify-otp")
    public AuthTokenResponse verifyOtp(@RequestBody VerifyOtpRequest req) {
        return authService.verifyLoginOtp(req);
    }

    @PostMapping("/resend-otp")
    public OtpChallengeResponse resendOtp(@RequestBody ResendOtpRequest req) {
        return authService.resendOtp(req);
    }

    @GetMapping("/me")
    public UserSession me(@AuthenticationPrincipal AuthenticatedUser user) {
        return new UserSession(
                user.id(), user.email(), user.loginType(), user.displayName(),
                user.role(), user.accessGroups(), false,
                user.linkedStaffId(), user.linkedStudentId()
        );
    }

    @PostMapping("/change-password")
    public AuthTokenResponse changePassword(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody ChangePasswordRequest req
    ) {
        return authService.changePassword(user, req);
    }

    // Activation endpoints
    @PostMapping("/activation/staff/start")
    public OtpChallengeResponse startStaffActivation(@RequestBody StaffActivationStartRequest req, HttpServletRequest http) {
        return activationService.startStaffActivation(req, http.getRemoteAddr());
    }

    @PostMapping("/activation/staff/verify-code")
    public Map<String, String> verifyStaffCode(@RequestBody StaffActivationVerifyCodeRequest req) {
        return activationService.verifyStaffInviteCode(req);
    }

    @PostMapping("/activation/staff/submit-future-email")
    public ActivationLinkResponse submitStaffFutureEmail(@RequestBody StaffActivationSubmitFutureEmailRequest req) {
        return activationService.submitStaffFutureEmail(req);
    }

    @PostMapping("/activation/student-parent/start")
    public ActivationLinkResponse startStudentParent(@RequestBody StudentParentActivationStartRequest req, HttpServletRequest http) {
        return activationService.startStudentOrParentActivation(req, http.getRemoteAddr());
    }

    @GetMapping("/activation/status/{tokenId}")
    public ActivationStatusResponse activationStatus(@PathVariable UUID tokenId) {
        return activationService.checkStatus(tokenId);
    }

    @PostMapping("/activation/complete")
    public SimpleMessageResponse completeActivation(@RequestBody CompleteActivationRequest req) {
        return activationService.completeActivation(req);
    }

    // Recovery endpoints
    @PostMapping("/recovery/start")
    public OtpChallengeResponse startRecovery(@RequestBody RecoveryStartRequest req, HttpServletRequest http) {
        return recoveryService.startRecovery(req, http.getRemoteAddr());
    }

    @PostMapping("/recovery/verify-otp")
    public RecoveryVerifyResponse verifyRecoveryOtp(@RequestBody RecoveryVerifyOtpRequest req) {
        return recoveryService.verifyRecoveryOtp(req);
    }

    @PostMapping("/recovery/change-password")
    public SimpleMessageResponse recoveryChangePassword(@RequestBody RecoveryChangePasswordRequest req) {
        return recoveryService.changePassword(req);
    }

    @PostMapping("/recovery/request-new-email")
    public OtpChallengeResponse recoveryNewEmailOtp(@RequestBody RecoveryRequestNewEmailRequest req) {
        return recoveryService.requestNewEmailOtp(req);
    }

    @PostMapping("/recovery/confirm-new-email")
    public SimpleMessageResponse recoveryConfirmNewEmail(@RequestBody RecoveryConfirmNewEmailRequest req) {
        return recoveryService.confirmNewEmail(req);
    }
}
