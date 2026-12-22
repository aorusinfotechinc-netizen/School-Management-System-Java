package com.schooldesk.desktop.ui.controller;

import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.dto.AuthDtos.ActivationLinkResponse;
import com.schooldesk.common.dto.AuthDtos.ActivationStatusResponse;
import com.schooldesk.common.dto.AuthDtos.AuthTokenResponse;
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
import com.schooldesk.common.dto.AuthDtos.VerifyOtpRequest;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.desktop.SchoolDeskApp;
import com.schooldesk.desktop.api.ApiClient;
import com.schooldesk.desktop.config.ServerConfigStore;
import com.schooldesk.desktop.ui.glass.GlassPane;
import com.schooldesk.desktop.ui.glass.LiquidBackdrop;
import java.util.Map;
import java.util.UUID;
import javafx.animation.KeyFrame;
import javafx.animation.Timeline;
import javafx.application.Platform;
import javafx.fxml.FXML;
import javafx.scene.control.Button;
import javafx.scene.control.CheckBox;
import javafx.scene.control.ComboBox;
import javafx.scene.control.Label;
import javafx.scene.control.PasswordField;
import javafx.scene.control.TextField;
import javafx.scene.layout.HBox;
import javafx.scene.layout.VBox;
import javafx.util.Duration;

public class LoginController {
    @FXML private LiquidBackdrop backdrop;
    @FXML private GlassPane brandGlass;
    @FXML private GlassPane authGlass;
    @FXML private CheckBox reducedEffectsBox;
    @FXML private Label serverUrlLabel;
    @FXML private Label bannerLabel;

    @FXML private Button tabStudent, tabParent, tabTeacher, tabActivate;
    @FXML private VBox loginPane, otpPane, activatePane, recoveryPane;
    @FXML private Label loginHeading, loginHint;
    @FXML private TextField loginEmailField, otpCodeField;
    @FXML private PasswordField loginPasswordField;
    @FXML private Label otpSubtitle, otpTimerLabel;
    @FXML private Button resendOtpBtn, signInBtn, verifyOtpBtn;

    // Activation
    @FXML private ComboBox<String> activateTypeBox;
    @FXML private VBox staffActBox, staffCodeBox, staffFutureBox, spActBox, waitLinkBox, createPwdBox;
    @FXML private TextField staffInvitedEmailField, staffActCodeField, staffFutureEmailField;
    @FXML private TextField spScholarField, spCodeField, spEmailField;
    @FXML private PasswordField actNewPwdField;
    @FXML private Label waitLinkLabel, suggestedPwdLabel;

    // Recovery
    @FXML private VBox recStep1, recStep2, recStep3;
    @FXML private TextField recEmailField, recCodeField, recNewEmailField, recNewEmailCodeField;
    @FXML private PasswordField recNewPwdField;
    @FXML private HBox recConfirmEmailRow;

    private ServerConfigStore config;
    private ApiClient api;
    private LoginType activeLoginType = LoginType.TEACHER;

    private UUID pendingOtpId;
    private int otpExpirySec;
    private int resendCooldownSec;
    private Timeline otpTimer;

    private UUID staffOtpId;
    private String staffActivationTicket;
    private UUID pendingVerifyTokenId;
    private String setupTicket;
    private Timeline linkPollTimer;

    private UUID recOtpId;
    private String recTicket;
    private UUID recNewEmailOtpId;

    public void init(ServerConfigStore config, ApiClient api) {
        this.config = config;
        this.api = api;

        serverUrlLabel.setText(config.getServerUrl());
        boolean reduced = config.isReducedEffects();
        reducedEffectsBox.setSelected(reduced);
        applyEffects(reduced);
        reducedEffectsBox.selectedProperty().addListener((o, a, b) -> {
            config.setReducedEffects(b);
            applyEffects(b);
        });

        activateTypeBox.getItems().setAll("Staff / Teacher (Invited Gmail)", "Student (Scholar Number)", "Parent (Scholar Number)");
        activateTypeBox.getSelectionModel().select(0);

        Platform.runLater(() -> {
            brandGlass.setBackdropSource(backdrop);
            authGlass.setBackdropSource(backdrop);
        });
        onSelectTeacher();
    }

    private void applyEffects(boolean reduced) {
        backdrop.setReducedEffects(reduced);
        brandGlass.setReducedEffects(reduced);
        authGlass.setReducedEffects(reduced);
    }

    private void setActiveTab(Button active) {
        for (Button b : new Button[]{tabStudent, tabParent, tabTeacher, tabActivate}) {
            b.getStyleClass().setAll(b == active ? "tab-btn-active" : "tab-btn");
        }
    }

    private void showMode(VBox mode) {
        stopTimers();
        for (VBox v : new VBox[]{loginPane, otpPane, activatePane, recoveryPane}) {
            v.setVisible(v == mode);
            v.setManaged(v == mode);
        }
        hideBanner();
    }

    @FXML private void onOpenServerSettings() {
        stopTimers();
        SchoolDeskApp.showServerSetup();
    }

    @FXML private void onSelectStudent() {
        activeLoginType = LoginType.STUDENT;
        setActiveTab(tabStudent);
        loginHeading.setText("Student Sign In");
        loginHint.setText("View your attendance, results, fees, homework, library books, and notices.");
        showMode(loginPane);
    }

    @FXML private void onSelectParent() {
        activeLoginType = LoginType.PARENT;
        setActiveTab(tabParent);
        loginHeading.setText("Parent Sign In");
        loginHint.setText("View your child's attendance, results, fees, homework, and notices.");
        showMode(loginPane);
    }

    @FXML private void onSelectTeacher() {
        activeLoginType = LoginType.TEACHER;
        setActiveTab(tabTeacher);
        loginHeading.setText("Teacher / Staff Sign In");
        loginHint.setText("Super Admin, Principal, teachers, and staff sign in here.");
        showMode(loginPane);
    }

    @FXML private void onSelectActivate() {
        setActiveTab(tabActivate);
        showMode(activatePane);
        onActivateTypeChange();
    }

    @FXML private void onBackToLogin() {
        showMode(loginPane);
    }

    @FXML private void onOpenRecovery() {
        recStep1.setVisible(true); recStep1.setManaged(true);
        recStep2.setVisible(false); recStep2.setManaged(false);
        recStep3.setVisible(false); recStep3.setManaged(false);
        recConfirmEmailRow.setVisible(false); recConfirmEmailRow.setManaged(false);
        showMode(recoveryPane);
    }

    // ---- Direct Sign In ----
    @FXML
    private void onSubmitLogin() {
        String email = loginEmailField.getText().trim();
        String pwd = loginPasswordField.getText();
        if (!ValidationUtils.isValidEmail(email) || pwd.isEmpty()) {
            showBanner("banner-error", "Enter a valid Gmail address and password.");
            return;
        }
        signInBtn.setDisable(true);
        api.post("/api/v1/auth/login", new LoginRequest(activeLoginType, email, pwd), AuthTokenResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    signInBtn.setDisable(false);
                    stopTimers();
                    api.setAccessToken(res.accessToken());
                    SchoolDeskApp.showPhase1Home(res.user());
                }))
                .exceptionally(ex -> {
                    Platform.runLater(() -> {
                        signInBtn.setDisable(false);
                        showBanner("banner-error", rootMessage(ex));
                    });
                    return null;
                });
    }

    @FXML
    private void onVerifyOtp() {
        String code = otpCodeField.getText().trim();
        if (!code.matches("\\d{6}")) {
            showBanner("banner-error", "Enter the 6-digit verification code.");
            return;
        }
        verifyOtpBtn.setDisable(true);
        api.post("/api/v1/auth/verify-otp", new VerifyOtpRequest(pendingOtpId, code), AuthTokenResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    verifyOtpBtn.setDisable(false);
                    stopTimers();
                    api.setAccessToken(res.accessToken());
                    SchoolDeskApp.showPhase1Home(res.user());
                }))
                .exceptionally(ex -> {
                    Platform.runLater(() -> {
                        verifyOtpBtn.setDisable(false);
                        showBanner("banner-error", rootMessage(ex));
                    });
                    return null;
                });
    }

    @FXML
    private void onResendOtp() {
        resendOtpBtn.setDisable(true);
        api.post("/api/v1/auth/resend-otp", new ResendOtpRequest(pendingOtpId), OtpChallengeResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    pendingOtpId = res.otpId();
                    otpExpirySec = res.expiresInSeconds();
                    resendCooldownSec = res.resendAfterSeconds();
                    startOtpTimer();
                    showBanner("banner-info", "A fresh 6-digit code has been sent.");
                }))
                .exceptionally(ex -> {
                    Platform.runLater(() -> {
                        resendOtpBtn.setDisable(false);
                        showBanner("banner-error", rootMessage(ex));
                    });
                    return null;
                });
    }

    private void startOtpTimer() {
        if (otpTimer != null) otpTimer.stop();
        updateOtpTimerText();
        otpTimer = new Timeline(new KeyFrame(Duration.seconds(1), e -> {
            if (otpExpirySec > 0) otpExpirySec--;
            if (resendCooldownSec > 0) resendCooldownSec--;
            updateOtpTimerText();
        }));
        otpTimer.setCycleCount(Timeline.INDEFINITE);
        otpTimer.play();
    }

    private void updateOtpTimerText() {
        otpTimerLabel.setText(String.format("Code expires in %d:%02d", otpExpirySec / 60, otpExpirySec % 60));
        resendOtpBtn.setDisable(resendCooldownSec > 0);
        resendOtpBtn.setText(resendCooldownSec > 0 ? "Resend (" + resendCooldownSec + "s)" : "Resend Code");
    }

    // ---- Activation Flows ----
    @FXML
    private void onActivateTypeChange() {
        boolean isStaff = activateTypeBox.getSelectionModel().getSelectedIndex() == 0;
        staffActBox.setVisible(isStaff); staffActBox.setManaged(isStaff);
        spActBox.setVisible(!isStaff); spActBox.setManaged(!isStaff);
        waitLinkBox.setVisible(false); waitLinkBox.setManaged(false);
        createPwdBox.setVisible(false); createPwdBox.setManaged(false);
    }

    @FXML
    private void onStaffActSendCode() {
        String email = staffInvitedEmailField.getText().trim();
        api.post("/api/v1/auth/activation/staff/start", new StaffActivationStartRequest(email), OtpChallengeResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    staffOtpId = res.otpId();
                    staffCodeBox.setVisible(true); staffCodeBox.setManaged(true);
                    showBanner("banner-info", "If this Gmail was invited, a 6-digit code has been sent to it.");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onStaffActVerifyCode() {
        if (staffOtpId == null) {
            showBanner("banner-error", "Invalid or expired activation code.");
            return;
        }
        api.post("/api/v1/auth/activation/staff/verify-code",
                new StaffActivationVerifyCodeRequest(staffOtpId, staffActCodeField.getText().trim()), Map.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    staffActivationTicket = String.valueOf(res.get("activationTicket"));
                    staffFutureBox.setVisible(true); staffFutureBox.setManaged(true);
                    showBanner("banner-success", "Invited Gmail verified. Now enter the Gmail you will use going forward.");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onStaffActSendLink() {
        api.post("/api/v1/auth/activation/staff/submit-future-email",
                new StaffActivationSubmitFutureEmailRequest(staffActivationTicket, staffFutureEmailField.getText().trim(), ""),
                ActivationLinkResponse.class)
                .thenAccept(res -> Platform.runLater(() -> startWaitingForVerificationLink(res)))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onStudentParentActStart() {
        LoginType lt = activateTypeBox.getSelectionModel().getSelectedIndex() == 1 ? LoginType.STUDENT : LoginType.PARENT;
        api.post("/api/v1/auth/activation/student-parent/start",
                new StudentParentActivationStartRequest(lt, spScholarField.getText().trim(), spCodeField.getText().trim(), spEmailField.getText().trim()),
                ActivationLinkResponse.class)
                .thenAccept(res -> Platform.runLater(() -> startWaitingForVerificationLink(res)))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    private void startWaitingForVerificationLink(ActivationLinkResponse res) {
        pendingVerifyTokenId = res.tokenId();
        waitLinkLabel.setText(res.message());
        waitLinkBox.setVisible(true); waitLinkBox.setManaged(true);
        showBanner("banner-info", "Open your Gmail link and click Confirm Gmail Address. This app checks automatically.");
        if (linkPollTimer != null) linkPollTimer.stop();
        linkPollTimer = new Timeline(new KeyFrame(Duration.seconds(4), e -> onPollLinkStatus()));
        linkPollTimer.setCycleCount(Timeline.INDEFINITE);
        linkPollTimer.play();
    }

    @FXML
    private void onPollLinkStatus() {
        if (pendingVerifyTokenId == null) return;
        api.get("/api/v1/auth/activation/status/" + pendingVerifyTokenId, ActivationStatusResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    waitLinkLabel.setText(res.message());
                    if (res.confirmed()) {
                        if (linkPollTimer != null) linkPollTimer.stop();
                        setupTicket = res.setupTicket();
                        waitLinkBox.setVisible(false); waitLinkBox.setManaged(false);
                        createPwdBox.setVisible(true); createPwdBox.setManaged(true);
                        showBanner("banner-success", "Gmail verified! Create your password below.");
                    } else if (res.expired()) {
                        if (linkPollTimer != null) linkPollTimer.stop();
                        showBanner("banner-error", res.message());
                    }
                }));
    }

    @FXML
    private void onSuggestPassword() {
        String pwd = ValidationUtils.generateStrongPassword(14);
        actNewPwdField.setText(pwd);
        suggestedPwdLabel.setText("Suggested strong password (save securely): " + pwd);
    }

    @FXML
    private void onCompleteActivation() {
        api.post("/api/v1/auth/activation/complete",
                new CompleteActivationRequest(setupTicket, actNewPwdField.getText()), SimpleMessageResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    onSelectTeacher();
                    showBanner("banner-success", res.message());
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    // ---- Recovery Flow ----
    @FXML
    private void onRecoveryStart() {
        api.post("/api/v1/auth/recovery/start",
                new RecoveryStartRequest(activeLoginType, recEmailField.getText().trim()), OtpChallengeResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    recOtpId = res.otpId();
                    recStep2.setVisible(true); recStep2.setManaged(true);
                    showBanner("banner-info", "If this Gmail is registered, a 6-digit recovery code has been sent.");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onRecoveryVerifyCode() {
        if (recOtpId == null) {
            showBanner("banner-error", "Invalid or expired recovery code.");
            return;
        }
        api.post("/api/v1/auth/recovery/verify-otp",
                new RecoveryVerifyOtpRequest(recOtpId, recCodeField.getText().trim()), RecoveryVerifyResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    recTicket = res.recoveryTicket();
                    recStep3.setVisible(true); recStep3.setManaged(true);
                    showBanner("banner-success", "Verified " + res.maskedEmail() + ". Choose Change Password or Change Gmail.");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onRecoveryChangePassword() {
        api.post("/api/v1/auth/recovery/change-password",
                new RecoveryChangePasswordRequest(recTicket, recNewPwdField.getText()), SimpleMessageResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    showMode(loginPane);
                    showBanner("banner-success", res.message());
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onRecoverySendNewEmailCode() {
        api.post("/api/v1/auth/recovery/request-new-email",
                new RecoveryRequestNewEmailRequest(recTicket, recNewEmailField.getText().trim()), OtpChallengeResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    recNewEmailOtpId = res.otpId();
                    recConfirmEmailRow.setVisible(true); recConfirmEmailRow.setManaged(true);
                    showBanner("banner-info", "Verification code sent to " + res.maskedEmail());
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onRecoveryConfirmNewEmail() {
        api.post("/api/v1/auth/recovery/confirm-new-email",
                new RecoveryConfirmNewEmailRequest(recTicket, recNewEmailOtpId, recNewEmailCodeField.getText().trim()),
                SimpleMessageResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    showMode(loginPane);
                    showBanner("banner-success", res.message());
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    private void stopTimers() {
        if (otpTimer != null) otpTimer.stop();
        if (linkPollTimer != null) linkPollTimer.stop();
    }

    private void showBanner(String styleClass, String message) {
        bannerLabel.getStyleClass().setAll(styleClass);
        bannerLabel.setText(message);
        bannerLabel.setVisible(true);
        bannerLabel.setManaged(true);
    }

    private void hideBanner() {
        bannerLabel.setVisible(false);
        bannerLabel.setManaged(false);
    }

    private String rootMessage(Throwable ex) {
        Throwable cur = ex;
        while (cur.getCause() != null) cur = cur.getCause();
        return cur.getMessage() == null ? "Request failed. Please check your connection." : cur.getMessage();
    }
}
